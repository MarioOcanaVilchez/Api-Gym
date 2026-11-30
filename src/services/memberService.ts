import { getMembers, getMember as getMemberBD, getMemberBuddys, getWorkoutRecomendation } from "../database/neo4j";
import { toHttpError } from "../utils/httpError";


export async function getAllMembers(){
    return await getMembers();
}

export async function getMember(id:string){
    try{
    return await getMemberBD(id);
    }catch(error){
        throw toHttpError(error);
    }
}

export async function getMemberbuddy(id:string){
    try{
    return await getMemberBuddys(id);
    }catch(error){
        throw toHttpError(error);
    }
}

export async function getRecomendationWorkout(id:string){
    try{
    return await getWorkoutRecomendation(id);
    }catch(error){
        throw toHttpError(error);
    }
}