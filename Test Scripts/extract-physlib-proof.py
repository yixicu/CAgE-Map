"""Export the Physlib-induced, proof-only LeanGraph subgraph from local Parquets."""
import argparse
import json
from pathlib import Path

import duckdb

PHYS = "4dab475e-fc9f-4f8c-8370-5a33d10b610d"
PARTS = ["statement_formal0.parquet", *(f"formal_dependency{i}.parquet" for i in range(3))]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("directory", type=Path, help="Directory containing the four local Parquets")
args = parser.parse_args()
source, *dependencies = [str(args.directory / part) for part in PARTS]
db = duckdb.connect()
decls = db.execute("""
    SELECT statement_id AS id, kind, module
    FROM read_parquet(?) WHERE paper_id = ? AND module LIKE 'Physlib.%'
    ORDER BY id
""", [source, PHYS]).fetchall()
if not decls or len({row[0] for row in decls}) != len(decls):
    raise ValueError("Missing or duplicate Physlib declarations")
db.execute("CREATE TABLE local_id(id VARCHAR PRIMARY KEY)")
db.executemany("INSERT INTO local_id VALUES (?)", [(row[0],) for row in decls])
edges = db.execute("""
    SELECT DISTINCT dep_id, src_id
    FROM read_parquet(?) e
    JOIN local_id premise ON premise.id = e.dep_id
    JOIN local_id result ON result.id = e.src_id
    WHERE edge_type = 'proof' AND dep_id <> src_id
    ORDER BY dep_id, src_id
""", [dependencies]).fetchall()
if not edges:
    raise ValueError("No Physlib proof dependencies")
print(json.dumps({"nodes": decls, "edges": edges}, separators=(",", ":")))
