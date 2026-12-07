# Research for Batch 1 (checked 2026-12-02)

Every figure published in Batch 1 comes from these notes. "Verified" means the official page was read on
2026-12-02. "Snippet only" means the official site blocked automated reads (HTTP 403: revenuquebec.ca, cnesst.gouv.qc.ca)
and the figure comes from a search-engine summary of that official page: **not published** unless noted.

## Payment dates
Sources: https://www.canada.ca/en/services/benefits/calendar.html ,
https://www.canada.ca/en/revenue-agency/services/child-family-benefits/benefit-payment-dates.html ,
https://www.canada.ca/en/revenue-agency/services/child-family-benefits/gst-hst-credit/payment-dates.html ,
https://www.retraitequebec.gouv.qc.ca/fr/dates-de-paiement/Pages/dates-de-paiement.aspx

| Benefit | 2026 | 2027 | Status |
|---|---|---|---|
| GST/HST credit, renamed "Canada Groceries and Essentials Benefit" from July 2026 | 01-05, 04-02, 07-03, 10-05 | 01-05, 04-05, 07-05, 10-05 | Verified (canada.ca) |
| Canada child benefit | 01-20, 02-20, 03-20, 04-20, 05-20, 06-19, 07-20, 08-20, 09-18, 10-20, 11-20, 12-11 | 01-20, 02-19, 03-19, 04-20, 05-20, 06-18, 07-20, 08-20, 09-20, 10-20, 11-19, 12-13 | Verified |
| OAS (= CPP dates) | 01-28, 02-25, 03-27, 04-28, 05-27, 06-26, 07-29, 08-27, 09-25, 10-28, 11-26, 12-22 | 01-27, 02-24, 03-25, 04-28, 05-27, 06-28, 07-28, 08-27, 09-27, 10-27, 11-26, 12-22 | Verified |
| RRQ / QPP pension ("le dernier jour ouvrable de chaque mois") | 11-30, 12-30 (Jan–Oct no longer on the page) | 01-29, 02-26, 03-31, 04-30, 05-31, 06-30, 07-30, 08-31, 09-29, 10-29, 11-30, 12-30 | Verified (Retraite Québec) |
| Allocation famille, quarterly | not on the live page | 01-05, 04-01, 07-02, 10-01 | Verified |
| Allocation famille, monthly | 11-02, 12-01 | 01-05, 02-01, 03-01, 04-01, 05-03, 06-01, 07-02, 08-02, 09-01, 10-01, 11-01, 12-01 | Verified |
| Crédit d'impôt pour solidarité | snippet: 07-03, 08-05, 09-04, 10-05, 11-05, 12-04 | snippet: 01-05 … 06-04 | **Not published**: revenuquebec.ca 403. Owner: paste the dates into `SOLIDARITY_DATES` in build.js after reading https://www.revenuquebec.ca/fr/citoyens/credits-dimpot/credit-dimpot-pour-solidarite/ |

## Statutory holidays (LNT art. 60, Loi sur la fête nationale art. 2) — verified on LégisQuébec (à jour au 15 octobre 2026)
https://www.legisquebec.gouv.qc.ca/fr/document/lc/N-1.1 , https://www.legisquebec.gouv.qc.ca/fr/document/lc/F-1.1
2026: 01-01 jeu, 04-03 ven (Vendredi saint) ou 04-06 lun (lundi de Pâques, au choix de l'employeur), 05-18 lun (lundi qui précède le 25 mai),
06-24 mer, 07-01 mer, 09-07 lun, 10-12 lun, 12-25 ven. 2027: 01-01 ven, 03-26 ven / 03-29 lun, 05-24 lun, 06-24 jeu, 07-01 jeu, 09-06 lun, 10-11 lun, 12-25 sam.
Holiday pay, LNT art. 62 (verbatim): "1/20 du salaire gagné au cours des quatre semaines complètes de paie précédant la semaine du congé,
sans tenir compte des heures supplémentaires"; commission: 1/60 over 12 complete weeks. Art. 63 (working the holiday), 64, 65 (absence the
working day before/after), 59.1 (tips included). Fête nationale: F-1.1 art. 4–6.
Construction holidays (CCQ, https://www.ccq.org/fr-CA/avantages-sociaux/dates-conges-vacances): été 2026 2026-07-19 → 2026-08-01;
hiver 2026-12-20 → 2027-01-02. Verified.

## Tax brackets / digital tax
Federal 2026 (verified, canada.ca current-year page): 14 % ≤ 58 523, 20.5 % ≤ 117 045, 26 % ≤ 181 440, 29 % ≤ 258 482, 33 %.
Quebec abatement 16.5 % (canada.ca Finance, verified). Quebec 2026: 14 % ≤ 54 345, 19 % ≤ 108 680, 24 % ≤ 132 245, 25.75 % (Revenu Québec,
snippet only; matches T4032-QC 2026 and the engine already in production).
Digital: federal GST/HST on digital services by non-residents since 2021-07-01 (verified, canada.ca digital-economy page);
QST on suppliers outside Québec since 2019-01-01 (Revenu Québec, snippet only; long-standing rule already described on /taxes-achats-en-ligne-quebec/).

## Salaries (read 2026-12-02)
Job Bank pages all say "These wages were updated on November 18, 2026", reference period 2024-2025, hourly low/median/high
(SAE = small-area estimate model). Quebec rows:
- Pharmacists NOC 31120 https://www.jobbank.gc.ca/marketreport/wages-occupation/18196/QC : 58.00 / 65.00 / 80.13
- Paramedical occupations NOC 32102 https://www.jobbank.gc.ca/marketreport/wages-occupation/4415/QC : 27.00 / 33.60 / 40.59
- Registered nurses NOC 31301 https://www.jobbank.gc.ca/marketreport/wages-occupation/993/QC : 28.00 / 41.00 / 52.60
- LPN NOC 32101 https://www.jobbank.gc.ca/marketreport/wages-occupation/4383/QC : 24.44 / 30.00 / 35.12
- Secondary teachers NOC 41220 https://www.jobbank.gc.ca/marketreport/wages-occupation/15904/QC : 29.01 / 48.08 / 60.24
- Elementary teachers NOC 41221 https://www.jobbank.gc.ca/marketreport/wages-occupation/2196/QC : 28.57 / 47.44 / 60.36
Regional rows: copied into build.js (SALARY_JOBS).
Scales:
- APES (pharmaciens, établissements de santé), CPNSSS PDF https://cpnsss.gouv.qc.ca/fileadmin/fichiers/Nomenclature/Categorie_5/Echelles_Salariales_Pharmaciens_vae.pdf :
  title 1320 Pharmacien II, 9 échelons: 2025-04-01→2026-03-30 52.12–65.81 $/h; 2026-04-01→2026-06-28 53.48–67.53; 2026-06-29→2027-03-31 58.79–74.24.
  A new title 1319 Pharmacien I (53.48–67.53) appears from 2026-06-29: published, but which title applies is not explained → page shows both, labelled.
- FIQ 2024-2028 (CPI-adjusted version) https://www.fiqsante.qc.ca/wp-content/uploads/2026/10/echelles-salariales-24-28-fr-ipc.pdf , 37.5 h/week:
  2471 Infirmière 18 échelons: 2026-04-01→2027-03-31 29.61–47.48; 1911 Infirmière clinicienne 31.06–55.04; 3455 Infirmière auxiliaire 12 échelons 27.78–37.08.
- Teachers, Entente nationale FSE-CSQ 2023-2028 clause 6-5.03 (CPN, official) https://cpn.gouv.qc.ca/wp-content/uploads/sites/2/2025/11/2026-02-04_FSE-CSQ_EntNat_2023-2028_INTERACTIVE_A1_final.pdf :
  16 échelons (not 17). Day 141 of 2024-25: 52 799–102 857; 2025-26: 54 119–105 432; 2026-27: 56 013–109 121 (before CPI).
  quebec.ca: scales "majorées de 0,11 % rétroactivement au 31 mars 2026" (CPI clause) https://www.quebec.ca/gouvernement/travailler-gouvernement/echelles-traitement
- Paramedics: no official scale found (agreements expired; ententes de principe announced July 2026). Job Bank only.
## Average salary (Statistics Canada)
- LFS 14-10-0064-01, Quebec, 2025: average hourly 35.05 $ (2024: 33.84), median hourly 30.00 $ (2024: 29.50); full-time 37.28 / 33.00;
  average weekly 1 242.71 $, median weekly 1 124.90 $.
- SEPH 14-10-0204-01, Quebec average weekly earnings incl. overtime, 2025: 1 256.69 $ (2024: 1 207.71).
- SEPH 14-10-0223-01 (monthly, SA): September 2026: 1 302.35 $.
