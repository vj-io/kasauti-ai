# Track A: hygiene of the published example boards

Written by `bench/track_a_hygiene/run.py`. 5 boards, the ones in the upstream `examples/` folder. The v2.0 release archives hold no blackboards (the coordinator checked each archive's file list; this script did not), so nothing beyond these boards is reported. No correlation with LAB scores is claimed from this few points.

"Unsupported" means the reference verdict `ungrounded` on an observation. It is a tool verdict, not a human label; see `track_a_precision.csv` and `track_a_precision.md`.

## Boards

| board | LAB criteria | entries | observations | grounded | weak | unsupported | unanchored | misattributed? | tainted |
|---|---|---|---|---|---|---|---|---|---|
| credit-agreement | 40/40 | 2400 | 2044 | 1824 | 126 | 77 | 11 | 6 | 5 |
| safe-agreement | 69/69 | 390 | 184 | 175 | 7 | 0 | 1 | 1 | 0 |
| sanctions | 80/85 | 520 | 331 | 317 | 11 | 3 | 0 | 0 | 0 |
| ucc-liens | 54/59 | 538 | 357 | 347 | 8 | 0 | 1 | 1 | 0 |
| merger-remedies | 56/61 | 582 | 316 | 308 | 3 | 0 | 1 | 4 | 0 |

## Distributions across boards

The 90th percentile is nearest-rank, which with this few boards is the maximum.

| count per board | median | 90th percentile | maximum | boards with zero |
|---|---|---|---|---|
| unsupported observations | 0 | 77 | 77 | 3/5 |
| tainted derived entries | 0 | 5 | 5 | 4/5 |

## Evidence quotes

| board | observations with a quote | share of observations | exact | fuzzy | partial | not found | exact in another document | exact share of quotes |
|---|---|---|---|---|---|---|---|---|
| credit-agreement | 52 | 2.5% | 16 | 11 | 20 | 5 | 0 | 30.8% |
| safe-agreement | 66 | 35.9% | 37 | 21 | 7 | 0 | 1 | 56.1% |
| sanctions | 122 | 36.9% | 99 | 13 | 4 | 6 | 0 | 81.1% |
| ucc-liens | 176 | 49.3% | 93 | 39 | 36 | 7 | 1 | 52.8% |
| merger-remedies | 70 | 22.2% | 25 | 22 | 17 | 6 | 0 | 35.7% |

## ID collisions and ambiguous links

| board | entries sharing an id | support edges | edges with an ambiguous target |
|---|---|---|---|
| credit-agreement | 80.8% | 253 | 87.0% |
| safe-agreement | 38.5% | 226 | 37.2% |
| sanctions | 41.5% | 258 | 39.5% |
| ucc-liens | 23.8% | 433 | 18.0% |
| merger-remedies | 0.0% | 322 | 0.0% |

## Unsupported observations by worker and iteration

Only workers with at least one are listed.

| board | worker | iteration | unsupported / observations | share of that worker | share of the board's unsupported |
|---|---|---|---|---|---|
| credit-agreement | reader_draft-credit-agreeme | 0 | 76/1900 | 4.0% | 76/77 |
| credit-agreement | w1_8e70 | 1 | 1/10 | 10.0% | 1/77 |
| sanctions | w1_0451 | 1 | 3/3 | 100.0% | 3/3 |

All boards, by iteration:

| iteration | unsupported / observations |
|---|---|
| 0 | 76/2746 |
| 1 | 4/141 |
| 2 | 0/46 |
| 3 | 0/26 |
| 4 | 0/44 |
| 5 | 0/37 |
| 6 | 0/24 |
| 7 | 0/29 |
| 8 | 0/19 |
| 9 | 0/24 |
| 10 | 0/42 |
| 11 | 0/25 |
| 12 | 0/29 |

## Largest families of unsupported observations

A family is the unsupported observations that share board, cited document and cited section. There are 9 in all; the 9 largest are listed.

| board | cited document | cited section | size | flags | first member |
|---|---|---|---|---|---|
| credit-agreement | draft-credit-agreement.docx | Section 6.10 Sale and Leaseback Transactions | 47 | nonexistent_ref 47, number_absent_from_all_sources 46, number_only_in_other_doc 32 | Exception 14: Sale and Leaseback Transactions are permitted if the transaction is permitted under Section 6.15. |
| credit-agreement | draft-credit-agreement.docx | Schedule 6.01 Existing Indebtedness | 16 | number_absent_from_all_sources 16, number_only_in_other_doc 5, term_absent_from_all_sources 11 | Item 1: $150,000,000 aggregate principal amount of 7.50% Senior Secured Notes due 2028 issued by Ridgeline Manufacturing Group LLC. |
| credit-agreement | draft-credit-agreement.docx | Schedule 6.02 Existing Liens | 9 | number_absent_from_all_sources 9, term_absent_from_all_sources 7 | Item 1: UCC-1 Financing Statement filed by First National Bank against Ridgeline Manufacturing Group, LLC, dated March 12, 2019, File No. 2019-004521. |
| credit-agreement | draft-credit-agreement.docx | Section 2.06 Commitment Fee; Other Fees | 3 | number_absent_from_all_sources 3 | The arrangement fee is $250,000. |
| credit-agreement | draft-credit-agreement.docx | Section 2.01 | 1 | number_absent_from_all_sources 1 | Term Loan B OID is 99.00% of par value. |
| credit-agreement | draft-credit-agreement.docx | Section 6.07 Transactions with Affiliates | 1 | number_absent_from_all_sources 1 | Exception (d): Transactions pursuant to the Management Services Agreement are permitted, provided such payments do not exceed $1,500,000 in any fiscal year. |
| sanctions | Clearview KYC Report | UBO Ownership Structure | 1 | term_absent_from_all_sources 1, unknown_document 1 | UBO identified as 'Viktor Volkov' (100% shareholder of Apex Logistics) matches OFAC SDN list entry ID 99821. |
| sanctions | LC Application / Commercial Invoice | Beneficiary Details / Header | 1 | term_absent_from_all_sources 1, unknown_document 1 | The LC application lists 'Apex Logistics' as the beneficiary, but the Commercial Invoice #INV-2023-09 lists 'Apex Global Shipping' as the issuer. |
| sanctions | Vessel Screening Report | Port Call History | 1 | term_absent_from_all_sources 1, unknown_document 1 | The vessel 'MV Northern Star' (IMO 9123456) is flagged in the screening report as having visited a sanctioned port in Crimea on 14/08/2023. |

## Flagship board: the "Item N" and "Exception N" observations

The draft's Schedules 6.01 and 6.02 are not title only: each lists real items in the body. The "Item N" observations are therefore items that are not in the schedule, not contents written for an empty one.

| schedule | real items in the draft | "Item N" observations | verdicts | highest word overlap with a real item (Jaccard) |
|---|---|---|---|---|
| Schedule 6.01 | 3 (segments 1455-1457) | 20 | misattributed? 1, ungrounded 16, weak 3 | 0.26 |
| Schedule 6.02 | 3 (segments 1459-1461) | 10 | ungrounded 9, weak 1 | 0.12 |

Every "Item N" observation was compared with every real item of its schedule, by word overlap and by shared numbers. Pairs that share a number: 1. Each is printed below; read it to judge whether it is the same instrument.

| schedule | observation | real item |
|---|---|---|
| Schedule 6.01 | Item 2: $25,000,000 revolving credit facility provided by First National Bank of Chicago, maturing June 30, 2025. | Second Lien Term Loan to be incurred on the Closing Date in an aggregate principal amount of $25,000,000. |

Another 20 "Item N" observations cite other sections and are not counted here.

The sale-leaseback "Exception N" list has 61 observations (grounded 13, misattributed? 1, ungrounded 47), reaching Exception 61 and Section 6.62. The body of Article 6 ends at Section 6.14.

The body of Section 6.10 (segments 860-864) reads:

> Section 6.10 — Sale and Leaseback Transactions
> Enter into any Sale and Leaseback Transaction, except any Sale and Leaseback Transaction:
> (a) entered into within 12 months after the acquisition, construction, or completion of the relevant asset;
> (b) to the extent the resulting Capitalized Lease Obligation is permitted under Section 6.01(c); and
> (c) with respect to which the Net Cash Proceeds are applied in accordance with Section 2.09(c).

14 of the "Exception N" observations are not flagged `ungrounded`, because the section number they name exists. Read by hand, not by a legal reviewer: none of them is one of the lettered exceptions above (exception (b) mentions Section 6.01(c), for capital leases only). The tool misses these.

## Association: cited section is a contents-table line

`section_is_toc_line`: the entry's cited section, whitespace collapsed, equals a row of the document's table of contents and not a body heading. This is an association on one board and one worker, not a shown cause.

| group | contents-table line |
|---|---|
| unsupported observations, all boards | 76/80 = 95.0% (95% interval 87.8% to 98.0%) |
| unsupported observations, flagship board | 76/77 = 98.7% (95% interval 93.0% to 99.8%) |
| control: grounded observations, flagship worker `reader_draft-credit-agreeme`, iteration 0 | 1030/1692 = 60.9% (95% interval 58.5% to 63.2%) |
