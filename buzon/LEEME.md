# Buzón de picks

Cada archivo `.json` de esta carpeta se mete solo en el registro (función `buzon`, cada 10 minutos).
No hace falta publicar la web. Un pick ya guardado nunca se pisa ni se duplica.

Formato: `{ "picks": [ { "date": "AAAA-MM-DD", "package": "soccer|exclusiva|asegurada|props|free|instagram", "section": "...", "sport": "SOCCER", "event": "A vs B", "pick": "...", "betType": "Moneyline", "units": 10, "odds": -110 } ] }`
