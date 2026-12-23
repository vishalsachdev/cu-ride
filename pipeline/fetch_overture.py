import duckdb
from common import *
R='s3://overturemaps-us-west-2/release/2026-12-16.0'
c=duckdb.connect(); c.execute("install spatial;load spatial;install httpfs;load httpfs;set s3_region='us-west-2'")
bb=f"bbox.xmin<{E} and bbox.xmax>{W} and bbox.ymin<{N} and bbox.ymax>{S}"
import sys
for t,th in [('building','buildings'),('building_part','buildings'),('place','places')]:
    c.execute(f"copy (select * from read_parquet('{R}/theme={th}/type={t}/*',hive_partitioning=1) where {bb}) to '{RAW}/ov_{t}.parquet'")
    print(t,c.execute(f"select count(*) from '{RAW}/ov_{t}.parquet'").fetchone(),flush=True)
