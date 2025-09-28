# Asseco ERP – demo (SPA + Netlify Functions)

## Szybki deploy (GitHub + Netlify)
1. Stwórz repo i wgraj zawartość paczki.
2. Netlify → *Add new site* → *Import from Git*.
   - Build command: *(puste)*
   - Publish directory: `.`
3. Po deploy: sprawdź `/.netlify/functions/api/health` – powinno zwrócić `{ ok: true, ... }`.

## Netlify CLI (alternatywa)
```bash
npm i -g netlify-cli
netlify init
netlify deploy --prod --dir="." --functions="netlify/functions"
```

## Role (RBAC) – nagłówek `X-Roles`
W SPA możesz wybrać rolę; serwer honoruje: Admin, Sales, Planner, Production, Warehouse, Finance, QA, Maintenance, HR, CRM, Viewer.

## Endpointy (skrót)
- `/health`
- `/sales/orders` GET/POST/PATCH/DELETE
- `/purchases/orders` GET/POST/PATCH/DELETE
- `/production/mo` GET/POST/PATCH/DELETE
- `/inventory` GET
- `/inventory/movements` GET/POST
- `/mrp/run` POST
- `/quality/ncr` GET/POST/PATCH/DELETE
- `/maintenance/wo` GET/POST/PATCH/DELETE
- `/finance/invoices/sales|purchases` GET/POST/PATCH/DELETE
- `/hr/employees` GET/POST/PATCH/DELETE
- `/crm/leads` GET/POST/PATCH/DELETE
- `/audit` GET
- `/config/numbering|payments|workflow` GET/POST
- `/documents/invoice/{id}` GET (PDF), `/documents/movement/{id}`, `/documents/mo/{id}`
- `/files` POST, `/files/{id}` GET