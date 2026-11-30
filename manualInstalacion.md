# 📘 Manual de Instalación y Uso de Neo4j Enterprise en Docker

Guía rápida para desplegar **Neo4j Enterprise** con Docker, inicializar la base de datos del proyecto (`gym`) y utilizar el conector oficial `neo4j-driver` desde Node.js / TypeScript para realizar operaciones CRUD.

---

## 📋 Requisitos previos

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) instalado y en ejecución.
- **Node.js** (v18 o superior) y **npm** instalados.

---

## 🐳 1. Instalación de Neo4j Enterprise en Docker

> [!NOTE]
> **¿Por qué Neo4j Enterprise?**  
> A diferencia de la edición *Community*, **Neo4j Enterprise** permite trabajar con **múltiples bases de datos** (por ejemplo, crear y usar la base de datos `gym` definida en `NEO4J_DATABASE`), además de exigir la aceptación explícita de la licencia mediante `NEO4J_ACCEPT_LICENSE_AGREEMENT`.

### Opción A: Usando `docker run`

Ejecuta el siguiente comando en tu terminal (PowerShell / Bash):

```bash
docker run -d \
  --name neo4j-gym \
  -p 7474:7474 \
  -p 7687:7687 \
  -e NEO4J_AUTH=neo4j/password123 \
  -e NEO4J_ACCEPT_LICENSE_AGREEMENT=yes \
  -v neo4j_gym_data:/data \
  -v neo4j_gym_logs:/logs \
  neo4j:enterprise
```

> En **PowerShell**, puedes ejecutarlo en una sola línea o usar el carácter `` ` `` en lugar de `\`.

### Opción B: Usando `docker-compose.yml`

Si prefieres gestionar el contenedor con Docker Compose, crea un archivo `docker-compose.yml`:

```yaml
services:
  neo4j:
    image: neo4j:enterprise
    container_name: neo4j-gym
    ports:
      - "7474:7474" # Neo4j Browser (HTTP)
      - "7687:7687" # Protocolo Bolt (Driver)
    environment:
      - NEO4J_AUTH=neo4j/password123
      - NEO4J_ACCEPT_LICENSE_AGREEMENT=yes
    volumes:
      - neo4j_gym_data:/data
      - neo4j_gym_logs:/logs
    restart: unless-stopped

volumes:
  neo4j_gym_data:
  neo4j_gym_logs:
```

Y levanta el servicio con:

```bash
docker compose up -d
```

### Parámetros importantes

| Parámetro / Variable | Descripción |
| :--- | :--- |
| `-p 7474:7474` | Puerto del **Neo4j Browser** (`http://localhost:7474`). |
| `-p 7687:7687` | Puerto del protocolo **Bolt** (`bolt://localhost:7687`), usado por el driver. |
| `NEO4J_AUTH` | Credenciales iniciales en formato `usuario/contraseña` (mínimo 8 caracteres). |
| `NEO4J_ACCEPT_LICENSE_AGREEMENT` | Obligatorio en la imagen Enterprise (`yes` o `eval` para evaluación). |
| `-v neo4j_gym_data:/data` | Volumen persistente para no perder los datos al reiniciar el contenedor. |

### Comprobar que está funcionando

1. Verifica que el contenedor está activo:
   ```bash
   docker ps
   ```
2. Abre el navegador en **`http://localhost:7474`** e inicia sesión con `neo4j` y la contraseña configurada en `NEO4J_AUTH`.

---

## 🗄️ 2. Crear la base de datos y cargar los datos iniciales

1. Desde **Neo4j Browser** (`http://localhost:7474`), crea la base de datos `gym` y selecciónala:
   ```cypher
   CREATE DATABASE gym IF NOT EXISTS;
   :use gym
   ```
2. Copia y ejecuta el contenido del archivo `data/data.neo4j` en el editor de Neo4j Browser (o cárgalo mediante `cypher-shell`):
   ```bash
   docker exec -i neo4j-gym cypher-shell -u neo4j -p password123 -d gym < data/data.neo4j
   ```

---

## 🔌 3. Crear el conector en Node.js / TypeScript

### Instalar el driver oficial

```bash
npm install neo4j-driver
```

### Configurar variables de entorno (`src/config/.env`)

```env
PORT=3002
NEO4J_URI=bolt://localhost:7687
NEO4J_USER=neo4j
NEO4J_PASSWORD=password123
NEO4J_DATABASE=gym
```

### Inicializar el Driver (`src/database/neo4j.ts`)

El objeto `Driver` gestiona el pool de conexiones y debe crearse **una única vez** al arrancar la aplicación. Para cada operación se abre una `Session` y se cierra siempre en el bloque `finally`.

```ts
import neo4j, { Driver } from "neo4j-driver";

let connection: Driver;

export async function connectNeo4j() {
  connection = neo4j.driver(
    process.env.NEO4J_URI!,
    neo4j.auth.basic(process.env.NEO4J_USER!, process.env.NEO4J_PASSWORD!),
    { disableLosslessIntegers: true } // Convierte enteros de Neo4j a number de JS
  );

  // Comprueba que el servidor responde y las credenciales son válidas
  await connection.verifyConnectivity();
  console.log("Conectado a Neo4j correctamente");
}
```

---

## 🛠️ 4. Uso básico: Operaciones CRUD con Cypher y `neo4j-driver`

> **Buenas prácticas:** Usa siempre parámetros (`$nombre`, `$id`) en `session.run(query, params)` para evitar inyección Cypher y mejorar el rendimiento mediante caché de planes de ejecución.

### 4.1. Consultas (Read — `MATCH`)

Se utiliza `MATCH` para buscar nodos o relaciones y `RETURN` para devolver los campos deseados. Los resultados llegan en `result.records` y se leen con `record.get("alias")`.

```ts
const session = connection.session({ database: process.env.NEO4J_DATABASE });
try {
  const result = await session.run(
    `
    MATCH (m:Member)
    WHERE elementId(m) = $id
    RETURN elementId(m) AS id,
           m.name AS name,
           m.email AS email
    `,
    { id: "4:ejemplo:0" }
  );

  if (result.records.length === 0) return null;

  const record = result.records[0]!;
  return {
    id: record.get("id"),
    name: record.get("name"),
    email: record.get("email"),
  };
} finally {
  await session.close();
}
```

### 4.2. Inserciones (Create — `CREATE` / `MERGE`)

- **`CREATE`**: crea siempre un nuevo nodo o relación.
- **`MERGE`**: busca si ya existe el nodo/relación; si no existe, lo crea (evita duplicados).

```ts
const session = connection.session({ database: process.env.NEO4J_DATABASE });
try {
  const result = await session.run(
    `
    CREATE (w:Workout {
      name: $name,
      mode: $mode,
      trainerTips: $trainerTips,
      createdAt: $createdAt,
      updatedAt: $updatedAt
    })
    MERGE (eq:Equipment {name: $equipmentName})
    MERGE (w)-[:REQUIRES]->(eq)
    RETURN elementId(w) AS id, w.name AS name
    `,
    {
      name: "Fran",
      mode: "For Time",
      trainerTips: ["Mantén transiciones rápidas"],
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
      equipmentName: "barbell",
    }
  );

  const created = result.records[0]!;
  return { id: created.get("id"), name: created.get("name") };
} finally {
  await session.close();
}
```

### 4.3. Actualizaciones (Update — `MATCH` + `SET`)

Primero se localiza el nodo o relación con `MATCH` y después se modifican sus propiedades con `SET`.

```ts
const session = connection.session({ database: process.env.NEO4J_DATABASE });
try {
  const result = await session.run(
    `
    MATCH (m:Member)-[r:RECORD]->(w:Workout)
    WHERE elementId(r) = $id
    SET r.record = $record
    RETURN elementId(r) AS id, r.record AS record
    `,
    {
      id: "5:ejemplo:12",
      record: "02:45",
    }
  );

  if (result.records.length === 0) return null;
  const updated = result.records[0]!;
  return { id: updated.get("id"), record: updated.get("record") };
} finally {
  await session.close();
}
```

### 4.4. Eliminaciones (Delete — `DELETE` / `DETACH DELETE`)

- **`DELETE`**: elimina una relación o un nodo **sin relaciones**.
- **`DETACH DELETE`**: elimina un nodo junto con **todas sus relaciones** asociadas.

Puedes verificar si se borró algún elemento consultando `result.summary.counters.updates()`.

```ts
const session = connection.session({ database: process.env.NEO4J_DATABASE });
try {
  // Eliminar un nodo Workout y todas sus relaciones
  const result = await session.run(
    `
    MATCH (w:Workout)
    WHERE elementId(w) = $id
    DETACH DELETE w
    `,
    { id: "4:ejemplo:5" }
  );

  const deleted = result.summary.counters.updates().nodesDeleted > 0;
  return deleted;
} finally {
  await session.close();
}
```

---

## 🧹 Comandos útiles de Docker

```bash
# Ver logs del servidor Neo4j
docker logs -f neo4j-gym

# Detener el contenedor
docker stop neo4j-gym

# Volver a arrancar el contenedor
docker start neo4j-gym

# Eliminar el contenedor (conservando los volúmenes de datos)
docker rm -f neo4j-gym
```
