import neo4j, { Driver } from "neo4j-driver";
import dotenv from "dotenv";
import { toHttpError } from "../utils/httpError";
import {  Buddy, Exercise, Miembro, recommendatedWorkout, Workout, WorkoutRecord } from "../types/workout";

let connection:Driver;

export async function connectNeo4j() {
  const uri = process.env.NEO4J_URI;
  const user = process.env.NEO4J_USER;
  const password = process.env.NEO4J_PASSWORD;

  if (!uri || !user || !password) {
    throw new Error("Faltan variables de entorno de Neo4j (NEO4J_URI, NEO4J_USER, NEO4J_PASSWORD)");
  }

  connection = neo4j.driver(
    uri,
    neo4j.auth.basic(user, password),
    { disableLosslessIntegers: true }
  );
  // Comprueba que la conexión y las credenciales son válidas
  await connection.verifyConnectivity();
  console.log(`Conectado a Neo4j correctamente (${uri})`);
}

export async function closeNeo4j() {
  if (connection) {
    await connection.close();
  }
}

export async function getMembers():Promise<Miembro[]> {
  const session = connection.session({ database: process.env.NEO4J_DATABASE });
  try {
    const result = await session.run(`
      MATCH (m:Member)
      RETURN elementId(m) AS id,
             m.name AS name,
             m.gender AS gender,
             m.email AS email,
             m.dateOfBirth AS dateOfBirth,
             m.password AS password
      ORDER BY m.name
    `);
    // Cada fila es un Record de Neo4j; se accede con record.get("alias")
    return result.records.map((record) => ({
      id: record.get("id") as string,
      name: record.get("name") as string,
      gender: record.get("gender") as string,
      email: record.get("email") as string,
      dateOfBirth: record.get("dateOfBirth") as string,
      password: record.get("password") as string
    }));
  } catch (error) {
    throw toHttpError(error);
  } finally {
    await session.close();
  }
}

export async function getWorkouts():Promise<Workout[]> {
  const session = connection.session({ database: process.env.NEO4J_DATABASE });
  try {
    const result = await session.run(`
      MATCH (w:Workout)
      WITH w
      OPTIONAL MATCH (w)-[:REQUIRES]->(eq:Equipment)
      OPTIONAL MATCH (w)-[inc:INCLUDES]->(ex:Exercise)
      RETURN elementId(w) AS id,
             w.name AS name,
                   w.mode AS mode,
                   w.trainerTips AS trainerTips,
                   w.createdAt AS createdAt,
                   w.updatedAt AS updatedAt,
                   collect(DISTINCT eq.name) AS equipment,
                   collect(DISTINCT CASE
                     WHEN ex IS NULL THEN NULL
                     ELSE {name: ex.name, reps: inc.reps}
                   END) AS exercises
    `);
    return result.records.map((record) => ({
       id: record.get("id") as string,
        name: record.get("name") as string,
        mode: record.get("mode") as string,
        trainerTips: record.get("trainerTips") as string[],
        exercises: (record.get("exercises") as { name: string; reps: unknown }[]).map((ex) => ({
            name: ex.name,
            reps: neo4j.isInt(ex.reps) ? ex.reps.toNumber() : (ex.reps as number | string | null)
        })),
        equipment: record.get("equipment") as string[],
        createdAt: record.get("createdAt") as string,
        updatedAt: record.get("updatedAt") as string
    }));
  } catch (error) {
    throw toHttpError(error);
  } finally {
    await session.close();
  }
}

export async function getMember(id:string):Promise<Miembro | null> {
  const session = connection.session({ database: process.env.NEO4J_DATABASE });
  try {
    const result = await session.run(`
      MATCH (m:Member) WHERE elementId(m) = $id
      RETURN elementId(m) AS id,
             m.name AS name,
             m.gender AS gender,
             m.email AS email,
             m.dateOfBirth AS dateOfBirth,
             m.password AS password
      ORDER BY m.name
    `,{id});
    if (result.records.length === 0) return null;
    const record = result.records[0]!;
    return {
      id: record.get("id") as string,
      name: record.get("name") as string,
      gender: record.get("gender") as string,
      email: record.get("email") as string,
      dateOfBirth: record.get("dateOfBirth") as string,
      password: record.get("password") as string
    };
  } catch (error) {
    if (error instanceof neo4j.Neo4jError && error.code === "Neo.ClientError.Statement.ArgumentError") {
      return null;
    }
    throw toHttpError(error);
  } finally {
    await session.close();
  }
}

export async function getMemberBuddys(id:string):Promise<null | Buddy[]> {
  const session = connection.session({ database: process.env.NEO4J_DATABASE });
  try {
    const result = await session.run(`
      MATCH (m:Member)-[:RECORD]->(:Workout)-[:INCLUDES]->(ex:Exercise)<-[:INCLUDES]-(:Workout)<-[:RECORD]-(buddy:Member)
      WHERE elementId(m) = $id AND m <> buddy
      RETURN elementId(buddy) AS id,
            buddy.name AS name,
            collect(DISTINCT ex.name) AS sharedExercises,
            count(DISTINCT ex) AS affinityScore
      ORDER BY affinityScore DESC
    `,{id});
    return result.records.map((record) => ({
      id: record.get("id") as string,
      name: record.get("name") as string,
      sharedExercises: record.get("sharedExercises") as string[],
      affinityScore: record.get("affinityScore") as number
    }));
  } catch (error) {
    if (error instanceof neo4j.Neo4jError && error.code === "Neo.ClientError.Statement.ArgumentError") {
      return null;
    }
    throw toHttpError(error);
  } finally {
    await session.close();
  }
}

export async function getWorkoutRecomendation(id:string):Promise<null | recommendatedWorkout[]> {
  const session = connection.session({ database: process.env.NEO4J_DATABASE });
  try {
    const result = await session.run(`
      MATCH (m:Member)-[:RECORD]->(:Workout)-[:INCLUDES]->(ex:Exercise)<-[:INCLUDES]-(rec:Workout)
      WHERE elementId(m) = $id AND NOT (m)-[:RECORD]->(rec)
      RETURN elementId(rec) AS id,
            rec.name AS workoutName,
            rec.mode AS mode,
            collect(DISTINCT ex.name) AS matchingExercises,
            count(DISTINCT ex) AS relevance
      ORDER BY relevance DESC
    `,{id});
    return result.records.map((record) => ({
      id: record.get("id") as string,
      workoutName: record.get("workoutName") as string,
      mode: record.get("mode") as string,
      matchingExercises: record.get("matchingExercises") as string[],
      relevance: record.get("relevance") as number
    }));
  } catch (error) {
    if (error instanceof neo4j.Neo4jError && error.code === "Neo.ClientError.Statement.ArgumentError") {
      return null;
    }
    throw toHttpError(error);
  } finally {
    await session.close();
  }
}

export async function getWorkout(id:string):Promise<Workout | null> {
  const session = connection.session({ database: process.env.NEO4J_DATABASE });
  try {
    const result = await session.run(`
      MATCH (w:Workout) WHERE elementId(w) = $id
      WITH w
      OPTIONAL MATCH (w)-[:REQUIRES]->(eq:Equipment)
      OPTIONAL MATCH (w)-[inc:INCLUDES]->(ex:Exercise)
      RETURN elementId(w) AS id,
             w.name AS name,
                   w.mode AS mode,
                   w.trainerTips AS trainerTips,
                   w.createdAt AS createdAt,
                   w.updatedAt AS updatedAt,
                   collect(DISTINCT eq.name) AS equipment,
                   collect(DISTINCT CASE
                     WHEN ex IS NULL THEN NULL
                     ELSE {name: ex.name, reps: inc.reps}
                   END) AS exercises
    `,{id});
    if (result.records.length === 0) return null;
    const record = result.records[0]!;
    const exercises: Exercise[] = (record.get("exercises") as { name: string; reps: unknown }[]).map((ex) => ({
            name: ex.name,
            reps: neo4j.isInt(ex.reps) ? ex.reps.toNumber() : (ex.reps as number | string | null)
        }));
    return {
            id: record.get("id") as string,
            name: record.get("name") as string,
            mode: record.get("mode") as string,
            trainerTips: record.get("trainerTips") as string[],
            exercises,
            equipment: record.get("equipment") as string[],
            createdAt: record.get("createdAt") as string,
            updatedAt: record.get("updatedAt") as string
        };
  } catch (error) {
    if (error instanceof neo4j.Neo4jError && error.code === "Neo.ClientError.Statement.ArgumentError") {
      return null;
    }
    throw toHttpError(error);
  } finally {
    await session.close();
  }
}

export async function getRecords(): Promise<WorkoutRecord[]> {
  const session = connection.session({ database: process.env.NEO4J_DATABASE });
  try {
    const result = await session.run(`
      MATCH (m:Member)-[r:RECORD]->(w:Workout)
      RETURN elementId(r) AS id,
             elementId(w) AS workout,
             r.record AS record,
             elementId(m) AS memberId
    `);
    return result.records.map((rec) => {
      const memberId = rec.get("memberId") as string | null;
      return {
        id: rec.get("id") as string,
        workout: rec.get("workout") as string,
        record: rec.get("record") as string,
        ...(memberId
          ? {
              memberId,
              member: `/api/v1/members/${memberId}`
            }
          : {})
      };
    });
  } catch (error) {
    throw toHttpError(error);
  } finally {
    await session.close();
  }
}

export async function getRecord(id: string): Promise<WorkoutRecord | null> {
  const session = connection.session({ database: process.env.NEO4J_DATABASE });
  try {
    const result = await session.run(
      `
      MATCH (m:Member)-[r:RECORD]->(w:Workout)
      WHERE elementId(r) = $id
      RETURN elementId(r) AS id,
             elementId(w) AS workout,
             r.record AS record,
             elementId(m) AS memberId
      `,
      { id }
    );
    if (result.records.length === 0) return null;
    const rec = result.records[0]!;
    const memberId = rec.get("memberId") as string | null;
    return {
      id: rec.get("id") as string,
      workout: rec.get("workout") as string,
      record: rec.get("record") as string,
      ...(memberId
        ? {
            memberId,
            member: `/api/v1/members/${memberId}`
          }
        : {})
    };
  } catch (error) {
    if (error instanceof neo4j.Neo4jError && error.code === "Neo.ClientError.Statement.ArgumentError") {
      return null;
    }
    throw toHttpError(error);
  } finally {
    await session.close();
  }
}

export async function createWorkout(workout:Workout):Promise<Workout>{
    const session = connection.session({ database: process.env.NEO4J_DATABASE });
    try{
        const result = await session.run(`
            CREATE (w:Workout {name: $name})
            SET w.mode = $modo, w.trainerTips = $trainerTips, w.createdAt = $createdAt, w.updatedAt = $updatedAt
            FOREACH (eqName IN $equipment |
                MERGE (eq:Equipment {name: eqName})
                MERGE (w)-[:REQUIRES]->(eq)
            )
            FOREACH (exItem IN $exercises |
                MERGE (ex:Exercise {name: exItem.name})
                MERGE (w)-[inc:INCLUDES]->(ex)
                SET inc.reps = exItem.reps
            )
            WITH w
            OPTIONAL MATCH (w)-[:REQUIRES]->(eq:Equipment)
            OPTIONAL MATCH (w)-[inc:INCLUDES]->(ex:Exercise)
            RETURN elementId(w) AS id,
                   w.name AS name,
                   w.mode AS mode,
                   w.trainerTips AS trainerTips,
                   w.createdAt AS createdAt,
                   w.updatedAt AS updatedAt,
                   collect(DISTINCT eq.name) AS equipment,
                   collect(DISTINCT CASE
                     WHEN ex IS NULL THEN NULL
                     ELSE {name: ex.name, reps: inc.reps}
                   END) AS exercises
            `,{
                name: workout.name,
                modo: workout.mode,
                trainerTips: workout.trainerTips ?? [],
                exercises: (workout.exercises ?? []).map((ex) => ({
                    name: ex.name,
                    reps: ex.reps ?? null
                })),
                equipment: workout.equipment ?? [],
                createdAt: workout.createdAt,
                updatedAt: workout.updatedAt
            });
        const record = result.records[0]!;
        const exercises: Exercise[] = (record.get("exercises") as { name: string; reps: unknown }[]).map((ex) => ({
            name: ex.name,
            reps: neo4j.isInt(ex.reps) ? ex.reps.toNumber() : (ex.reps as number | string | null)
        }));
        return {
            id: record.get("id") as string,
            name: record.get("name") as string,
            mode: record.get("mode") as string,
            trainerTips: record.get("trainerTips") as string[],
            exercises,
            equipment: record.get("equipment") as string[],
            createdAt: record.get("createdAt") as string,
            updatedAt: record.get("updatedAt") as string
        };
    }catch(error){
        throw toHttpError(error);
    }finally{
        await session.close();
    }
}

export async function updateWorkout(workout:Workout):Promise<Workout | null>{
    const session = connection.session({ database: process.env.NEO4J_DATABASE });
    try{
        const result = await session.run(`
            MATCH (w:Workout) WHERE elementId(w) = $id
            SET w.name = $name, w.mode = $modo, w.trainerTips = $trainerTips, w.updatedAt = $updatedAt
            WITH w
            OPTIONAL MATCH (w)-[rel:REQUIRES|INCLUDES]->()
            DELETE rel
            WITH DISTINCT w
            FOREACH (eqName IN $equipment |
                MERGE (eq:Equipment {name: eqName})
                MERGE (w)-[:REQUIRES]->(eq)
            )
            FOREACH (exItem IN $exercises |
                MERGE (ex:Exercise {name: exItem.name})
                MERGE (w)-[inc:INCLUDES]->(ex)
                SET inc.reps = exItem.reps
            )
            WITH w
            OPTIONAL MATCH (w)-[:REQUIRES]->(eq:Equipment)
            OPTIONAL MATCH (w)-[inc:INCLUDES]->(ex:Exercise)
            RETURN elementId(w) AS id,
                   w.name AS name,
                   w.mode AS mode,
                   w.trainerTips AS trainerTips,
                   w.createdAt AS createdAt,
                   w.updatedAt AS updatedAt,
                   collect(DISTINCT eq.name) AS equipment,
                   collect(DISTINCT CASE
                     WHEN ex IS NULL THEN NULL
                     ELSE {name: ex.name, reps: inc.reps}
                   END) AS exercises
            `,{
                id: workout.id,
                name: workout.name,
                modo: workout.mode,
                trainerTips: workout.trainerTips ?? [],
                exercises: (workout.exercises ?? []).map((ex) => ({
                    name: ex.name,
                    reps: ex.reps ?? null
                })),
                equipment: workout.equipment ?? [],
                createdAt: workout.createdAt,
                updatedAt: workout.updatedAt
            });
        if (result.records.length === 0) return null;
        const record = result.records[0]!;
        const exercises: Exercise[] = (record.get("exercises") as { name: string; reps: unknown }[]).map((ex) => ({
            name: ex.name,
            reps: neo4j.isInt(ex.reps) ? ex.reps.toNumber() : (ex.reps as number | string | null)
        }));
        return {
            id: record.get("id") as string,
            name: record.get("name") as string,
            mode: record.get("mode") as string,
            trainerTips: record.get("trainerTips") as string[],
            exercises,
            equipment: record.get("equipment") as string[],
            createdAt: record.get("createdAt") as string,
            updatedAt: record.get("updatedAt") as string
        };
    }catch(error){
        if (error instanceof neo4j.Neo4jError && error.code === "Neo.ClientError.Statement.ArgumentError") {
            return null;
        }
        throw toHttpError(error);
    }finally{
        await session.close();
    }
  }

  export async function deleteWorkout(id:string):Promise<Boolean>{
    const session = connection.session({ database: process.env.NEO4J_DATABASE });
    try{
        const result = await session.run(`
            MATCH (w:Workout) WHERE elementId(w) = $id
            DETACH DELETE w
            `,{ id });
        return result.summary.counters.updates().nodesDeleted > 0;
    }catch(error){
      if (error instanceof neo4j.Neo4jError && error.code === "Neo.ClientError.Statement.ArgumentError") {
      return false;
    }
        throw toHttpError(error);
    }finally{
        await session.close();
    }
  }

  export async function createRecord(record: WorkoutRecord): Promise<WorkoutRecord | null> {
    const session = connection.session({ database: process.env.NEO4J_DATABASE });
    try {
      const result = await session.run(
        `
        MATCH (m:Member) WHERE elementId(m) = $memberId
        MATCH (w:Workout) WHERE elementId(w) = $workout
        CREATE (m)-[r:RECORD {record: $record}]->(w)
        RETURN elementId(r) AS id,
               elementId(w) AS workout,
               r.record AS record,
               elementId(m) AS memberId
        `,
        {
          memberId: record.memberId ?? "",
          workout: record.workout,
          record: record.record
        }
      );
      if (result.records.length === 0) return null;
      const rec = result.records[0]!;
      const memberId = rec.get("memberId") as string | null;
      return {
        id: rec.get("id") as string,
        workout: rec.get("workout") as string,
        record: rec.get("record") as string,
        ...(memberId
          ? {
              memberId,
              member: `/api/v1/members/${memberId}`
            }
          : {})
      };
    } catch (error) {
      if (error instanceof neo4j.Neo4jError && error.code === "Neo.ClientError.Statement.ArgumentError") {
        return null;
      }
      throw toHttpError(error);
    } finally {
      await session.close();
    }
  }

  export async function updateRecord(record: WorkoutRecord): Promise<WorkoutRecord | null> {
    const session = connection.session({ database: process.env.NEO4J_DATABASE });
    try {
      const result = await session.run(
        `
        MATCH (m:Member)-[r:RECORD]->(w:Workout)
        WHERE elementId(r) = $id
        SET r.record = $record
        RETURN elementId(r) AS id,
               elementId(w) AS workout,
               r.record AS record,
               elementId(m) AS memberId
        `,
        {
          id: record.id,
          record: record.record
        }
      );
      if (result.records.length === 0) return null;
      const rec = result.records[0]!;
      const memberId = rec.get("memberId") as string | null;
      return {
        id: rec.get("id") as string,
        workout: rec.get("workout") as string,
        record: rec.get("record") as string,
        ...(memberId
          ? {
              memberId,
              member: `/api/v1/members/${memberId}`
            }
          : {})
      };
    } catch (error) {
      if (error instanceof neo4j.Neo4jError && error.code === "Neo.ClientError.Statement.ArgumentError") {
        return null;
      }
      throw toHttpError(error);
    } finally {
      await session.close();
    }
  }

  export async function deleteRecord(id: string): Promise<boolean> {
    const session = connection.session({ database: process.env.NEO4J_DATABASE });
    try {
      const result = await session.run(
        `
        MATCH (:Member)-[r:RECORD]->(:Workout)
        WHERE elementId(r) = $id
        DELETE r
        `,
        { id }
      );
      return result.summary.counters.updates().relationshipsDeleted > 0;
    } catch (error) {
      if (error instanceof neo4j.Neo4jError && error.code === "Neo.ClientError.Statement.ArgumentError") {
        return false;
      }
      throw toHttpError(error);
    } finally {
      await session.close();
    }
  }