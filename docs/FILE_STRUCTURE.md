# College Portal — File Structure

## કયું રાખવું

`college-portal/` મુખ્ય working project રાખો. તેમાં સોર્સ સાથે સ્થાનિક uploads પણ છે. ZIP ઉપલબ્ધ હોય તો તેને અલગ backup તરીકે રાખી શકાય.

## પ્રોજેક્ટનું માળખું

```text
college-portal/
├── backend/
│   ├── src/
│   │   ├── app.js
│   │   ├── server.js
│   │   ├── config.js
│   │   ├── db.js
│   │   ├── utils.js
│   │   ├── lib/
│   │   ├── middleware/
│   │   ├── routes/
│   │   └── services/
│   ├── tests/
│   ├── uploads/
│   │   ├── branding/
│   │   └── photos/
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   ├── index.css
│   │   ├── components/
│   │   │   ├── layout/
│   │   │   ├── payroll/
│   │   │   └── ui/
│   │   ├── context/
│   │   ├── lib/
│   │   └── portals/
│   │       ├── accountant/
│   │       ├── admin/
│   │       ├── auth/
│   │       ├── professor/
│   │       └── student/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   ├── tailwind.config.js
│   └── postcss.config.js
├── docs/ — project documents and file structure
├── database/
│   ├── college_portal.sql
│   ├── college_portal_no_demo.sql
│   ├── reference/ — additional schema reference
│   └── migrations/
├── scripts/
├── .env
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
└── README.md
```

## દરેક ભાગનું કામ

- **backend/src/routes** — API માટેના endpoints.
- **backend/src/services** — ફી, પરિણામ, ટાઇમટેબલ અને અન્ય સુવિધાઓનું કાર્ય.
- **backend/src/lib** — સામાન્ય ગણતરીઓ અને સહાયક functions.
- **backend/src/middleware** — API request પ્રક્રિયામાં વપરાતા સામાન્ય modules.
- **backend/tests** — backend માટેની test ફાઇલો.
- **backend/uploads** — સ્થાનિક રીતે અપલોડ થયેલી ઇમેજ; ઉપયોગ તપાસ્યા વિના કાઢશો નહીં.
- **frontend/src/portals** — અલગ વપરાશકર્તા પ્રકારની સ્ક્રીન.
- **frontend/src/components** — ફરી વાપરી શકાય તેવા UI ભાગો.
- **frontend/src/context** — એપની વહેંચાયેલી state.
- **frontend/src/lib** — frontendના સહાયક functions.
- **database/migrations** — database માળખામાં ફેરફાર માટેની SQL ફાઇલો.
- **database/*.sql** — databaseની SQL ફાઇલો.
- **scripts** — development અને demo data સંબંધિત scripts.
- **package.json અને package-lock.json** — project commands અને dependency માહિતી.

## Generated ફોલ્ડરો

`node_modules/` dependencies માટે, `dist/` build output માટે અને `.git/` Git ઇતિહાસ માટે છે. ઉપરના treeમાં આ generated ફોલ્ડરો દર્શાવ્યા નથી. પ્રોજેક્ટના સોર્સને ફરી ગોઠવવાની જરૂર મળી નથી, તેથી હાલના paths જ રાખ્યા છે.

વધારાની `schema.sql` ફાઇલ `database/reference/` માં અને timetable specification `docs/` માં રાખ્યાં છે. આ reference ફાઇલ આપમેળે migration તરીકે ચલાવવામાં આવતી નથી.
