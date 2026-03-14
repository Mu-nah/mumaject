# Frontend

React + Vite frontend for the Document Manager app.

## Sections
- Templates: upload/manage PDF templates
- Send Document: create signing submissions and assign signers
- Submissions: track and update submission statuses
- Converter: run file conversion tools

## Run
```bash
npm install
npm run dev
```

Default API base is `http://localhost:8000/api`.

To override:

```bash
# .env
VITE_API_URL=http://localhost:8000
```
