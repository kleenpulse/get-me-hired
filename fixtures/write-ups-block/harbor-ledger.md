---
title: Harbor Ledger
description: |-
  I worked at Kestrel Freight from Jan 2024 to Sep 2024 and built Harbor Ledger, a shipping-cost tracker: rates, invoices and routes in one place.

  ### What I built

  - Rate tables: imported 1,200 carrier rates from spreadsheets, with a preview before each import.
  - Cut the monthly close from 9 days to 3 days with one reconciliation screen.
  - Ran the pilot from Mar 2024 to Aug 2024 with 14 dispatchers.

  ### What I'd change

  The import screen grew to 40 options. Fewer would do.

  ### What broke

  - The first sync sent 300 duplicate invoices. A unique key on the carrier reference fixed it.
  - Time zones: two warehouses read the same cut-off as different days.

  ---

  Built with a lot of tea between 2023 and 2024.
link: 'https://harbor-ledger.example.com/'
image: /harbor-ledger-cover.png
date: 2026-02-14T09:30:00.000Z
stack:
  - TypeScript
  - React
  - Postgres
role: Design & Build
featured: true
is_work: true
---
