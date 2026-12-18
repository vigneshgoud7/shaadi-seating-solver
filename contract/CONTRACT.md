DATA (JSON, camelCase)
Guest  {id, name, family, accessible:bool, coldSensitive:bool}
Table  {id, capacity:int, warmth:0-100, accessible:bool, available:bool, x:int, y:int}
Edge   {a:guestId, b:guestId, type:"feud"|"friend"|"family", severity:1-10}
Wedding{weddingId, guests:[Guest], tables:[Table], edges:[Edge]}
Plan   {version:int, assignments:{guestId:tableId}, peaceScore:0-100,
        status:"OPTIMAL"|"FEASIBLE"|"INFEASIBLE", violations:[string]}
Diff   {moved:[{guestId,from,to}], keptCount:int, addedCount:int,
        peaceBefore:number, peaceAfter:number}

EVENTS {type, params}
 baraat_early   {count:int}                 -> lock first N guests in current seats
 heater_dies    {tableIds:[string]}         -> reduce warmth of those tables by 50
 extra_guests   {count:int, family:string}  -> add guests with family edges
 table_collapse {tableId:string}            -> available=false

PYTHON INTERFACE (solver/api.py)
 solve(wedding:dict, locked:dict|None=None, previous:dict|None=None) -> Plan dict
 apply_chaos(wedding:dict, plan:dict, event:dict) -> {wedding, plan, diff}

HTTP API
 GET  /demo-wedding                  -> Wedding
 POST /solve   {wedding, locked?}    -> {plan}
 POST /chaos   {wedding, plan, event}-> {wedding, plan, diff}
 GET  /plans/{weddingId}             -> [Plan]
