const fs = require("fs");
const os = require("os");
const path = require("path");
const mysql = require("mysql2/promise");

/**
 * Parse MySQL Workbench connections.xml to discover saved connections (defaulting to port 44444).
 */
function loadSavedConnections() {
    const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
    const xmlPath = path.join(appData, "MySQL", "Workbench", "connections.xml");
    const connections = [];

    try {
        if (fs.existsSync(xmlPath)) {
            const xml = fs.readFileSync(xmlPath, "utf8");
            const objRegex = /<value type="object" struct-name="db\.mgmt\.Connection"[^>]*>([\s\S]*?)<\/value>\s*(?=<value type="object"|<\/value>)/g;
            let match;
            while ((match = objRegex.exec(xml)) !== null) {
                const block = match[1];
                const getString = (key) => {
                    const m = block.match(new RegExp(`<value type="string" key="${key}">([^<]*)</value>`));
                    return m ? m[1] : undefined;
                };
                const getInt = (key) => {
                    const m = block.match(new RegExp(`<value type="int" key="${key}">([^<]*)</value>`));
                    return m ? parseInt(m[1], 10) : undefined;
                };
                connections.push({
                    name: getString("name") || "MySQL",
                    host: getString("hostName") || "127.0.0.1",
                    port: getInt("port") || 3306,
                    user: getString("userName") || "root",
                });
            }
        }
    } catch (_err) {
        // Ignore parse errors and fall back to default
    }

    if (connections.length === 0) {
        connections.push({
            name: "MySQL (Port 44444)",
            host: "127.0.0.1",
            port: 44444,
            user: "root",
        });
    }

    return connections;
}

async function withConnection(config, fn) {
    const conn = await mysql.createConnection({
        host: config.host || "127.0.0.1",
        port: Number(config.port) || 44444,
        user: config.user || "root",
        password: config.password ?? "",
        connectTimeout: 6000,
    });
    try {
        return await fn(conn);
    } finally {
        await conn.end().catch(() => {});
    }
}

async function listSchemas(config) {
    return withConnection(config, async (conn) => {
        const [rows] = await conn.query(
            `SELECT SCHEMA_NAME AS name
             FROM INFORMATION_SCHEMA.SCHEMATA
             WHERE SCHEMA_NAME NOT IN ('information_schema', 'mysql', 'performance_schema', 'sys')
             ORDER BY SCHEMA_NAME`
        );
        return rows.map((r) => r.name);
    });
}

async function introspectSchema(config, schemaName) {
    return withConnection(config, async (conn) => {
        const [tables] = await conn.query(
            `SELECT TABLE_NAME AS name,
                    TABLE_TYPE AS type,
                    ENGINE AS engine,
                    TABLE_ROWS AS rowCount,
                    TABLE_COMMENT AS comment
             FROM INFORMATION_SCHEMA.TABLES
             WHERE TABLE_SCHEMA = ?
             ORDER BY TABLE_NAME`,
            [schemaName]
        );

        const [columns] = await conn.query(
            `SELECT TABLE_NAME AS tableName,
                    COLUMN_NAME AS name,
                    ORDINAL_POSITION AS position,
                    COLUMN_TYPE AS columnType,
                    DATA_TYPE AS dataType,
                    IS_NULLABLE AS isNullable,
                    COLUMN_KEY AS columnKey,
                    COLUMN_DEFAULT AS defaultValue,
                    EXTRA AS extra,
                    COLUMN_COMMENT AS comment
             FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = ?
             ORDER BY TABLE_NAME, ORDINAL_POSITION`,
            [schemaName]
        );

        const [foreignKeys] = await conn.query(
            `SELECT kcu.CONSTRAINT_NAME AS constraintName,
                    kcu.TABLE_NAME AS fromTable,
                    kcu.COLUMN_NAME AS fromColumn,
                    kcu.REFERENCED_TABLE_SCHEMA AS toSchema,
                    kcu.REFERENCED_TABLE_NAME AS toTable,
                    kcu.REFERENCED_COLUMN_NAME AS toColumn,
                    kcu.ORDINAL_POSITION AS position,
                    rc.UPDATE_RULE AS updateRule,
                    rc.DELETE_RULE AS deleteRule
             FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
             LEFT JOIN INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS rc
               ON rc.CONSTRAINT_SCHEMA = kcu.CONSTRAINT_SCHEMA
              AND rc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
              AND rc.TABLE_NAME = kcu.TABLE_NAME
             WHERE kcu.TABLE_SCHEMA = ?
               AND kcu.REFERENCED_TABLE_NAME IS NOT NULL
             ORDER BY kcu.TABLE_NAME, kcu.CONSTRAINT_NAME, kcu.ORDINAL_POSITION`,
            [schemaName]
        );

        const fkColumnSet = new Set(foreignKeys.map((fk) => `${fk.fromTable}.${fk.fromColumn}`));
        const tableMap = new Map();

        for (const t of tables) {
            tableMap.set(t.name, {
                name: t.name,
                type: t.type,
                engine: t.engine || "",
                rowCount: Number(t.rowCount) || 0,
                comment: t.comment || "",
                columns: [],
            });
        }

        for (const col of columns) {
            const table = tableMap.get(col.tableName);
            if (!table) continue;
            table.columns.push({
                name: col.name,
                columnType: col.columnType,
                dataType: col.dataType,
                nullable: col.isNullable === "YES",
                isPrimary: col.columnKey === "PRI",
                isUnique: col.columnKey === "UNI",
                isIndexed: col.columnKey === "MUL",
                isForeignKey: fkColumnSet.has(`${col.tableName}.${col.name}`),
                defaultValue: col.defaultValue,
                extra: col.extra || "",
                comment: col.comment || "",
            });
        }

        return {
            schema: schemaName,
            tables: Array.from(tableMap.values()),
            relations: foreignKeys.map((fk) => ({
                id: `${fk.fromTable}.${fk.fromColumn}->${fk.toTable}.${fk.toColumn}`,
                constraintName: fk.constraintName,
                fromTable: fk.fromTable,
                fromColumn: fk.fromColumn,
                toSchema: fk.toSchema,
                toTable: fk.toTable,
                toColumn: fk.toColumn,
                updateRule: fk.updateRule || "RESTRICT",
                deleteRule: fk.deleteRule || "RESTRICT",
            })),
        };
    });
}

module.exports = {
    loadSavedConnections,
    listSchemas,
    introspectSchema,
};
