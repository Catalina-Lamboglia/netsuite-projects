# Automated Cross-Connect Provisioning (SuiteScript 2.1 User Event)

Validates physical rack port data pre-save (`beforeSubmit`), automatically generates **Data Center Work Orders** (`customrecord_datacenter_work_order`), and dispatches clickable deep-link alerts to the Network Operations Center (NOC) queue when a Sales Order containing Cross-Connect SKUs transitions to `Pending Fulfillment` (`afterSubmit`).

---

## Structure

```text
cross-connect-provisioning/
├── README.md
├── src/
│   ├── lib/
│   │   ├── config_util.js               # Cached single-source-of-truth config loader (N/cache + N/search)
│   │   ├── cross_connect_service.js     # Domain rules: A/Z port validation, state guards & line extraction
│   │   └── provisioning_util.js         # Custom record builder, sublist stamper, alerts & M/R task queue
│   └── userevent/
│       └── provision_cross_connect_ue.js # Sales Order beforeSubmit & afterSubmit orchestrator
└── tests/
    ├── cross_connect_service.test.js    # Jest unit tests for validation & line extraction rules
    └── provisioning_util.test.js        # Jest unit tests for NetSuite record writes, alerts & task queuing
```

---

## Execution Flow

### 1. Pre-Save Gatekeeper (`beforeSubmit`)
* **Conditional Port Validation:** Scans all `item` sublist lines flagged with `custcol_requires_noc_provisioning` (sourced natively from the Item Master SKU) and throws a blocking `MISSING_CROSS_CONNECT_PORTS` error (`N/error`) if either `custcol_a_side_rack_port` or `custcol_z_side_rack_port` is blank. Protects UI entries, CSV imports, and CRM integrations alike.

### 2. Provisioning & Alerting Engine (`afterSubmit`)
1. **State Transition Guard:** Compares `oldRecord` vs. `newRecord` `orderstatus` so provisioning triggers strictly on the transition into `Pending Fulfillment` (`B`), preventing infinite recursion and ignoring subsequent administrative edits.
2. **Line Filtering & Idempotency:** Extracts lines flagged with `custcol_requires_noc_provisioning` that do not already have a stamped Work Order (`custcol_provisioned_wo_ref`).
3. **Centralized Config & Governance Circuit Breaker:** Pulls NOC routing settings from a single Configuration Custom Record cached via `N/cache` (`config_util.js`). Checks `runtime.getCurrentScript().getRemainingUsage()` before looping—if an enterprise order exceeds the 1,000-unit User Event budget (~25+ lines), it offloads the Sales Order ID to an asynchronous **Map/Reduce** batch via `N/task`.
4. **Provisioning & Alerting:** Creates one Work Order per qualifying line, resolves its environment-specific URL via `url.resolveRecord()`, and emails the NOC queue.
5. **Back-Reference Stamp:** Reloads the Sales Order in Standard Mode (`isDynamic: false`) via `stampSublistFieldValues()` (since `context.newRecord` is read-only in `afterSubmit`) to write the generated Work Order IDs back onto the source lines.

---

## NetSuite Configuration

### Custom Record: Data Center Work Order (`customrecord_datacenter_work_order`)

| Field ID | Type | Source |
| :--- | :--- | :--- |
| `custrecord_wo_sales_order` | List/Record (`Transaction`) | Parent Sales Order ID |
| `custrecord_wo_customer` | List/Record (`Customer`) | Sales Order `entity` |
| `custrecord_wo_facility` | List/Record (`Location`) | Sales Order `location` |
| `custrecord_wo_service_item` | List/Record (`Item`) | Line `item` |
| `custrecord_wo_a_side_port` | Free-Form Text | Line `custcol_a_side_rack_port` |
| `custrecord_wo_z_side_port` | Free-Form Text | Line `custcol_z_side_rack_port` |
| `custrecord_wo_media_type` | List/Record (`Fiber Media`) | Line `custcol_fiber_media_type` |
| `custrecord_wo_sla_due_date` | Date | Line `custcol_provisioning_sla_date` |

### Custom Item & Sales Order Line Fields
* **Item Master (`custitem_requires_noc_provisioning`):** Checkbox on Cross-Connect SKUs; natively sources onto the Sales Order line.
* **Line Columns (`item` sublist):**
  * `custcol_requires_noc_provisioning` (Check Box — sourced from Item)
  * `custcol_a_side_rack_port` (Free-Form Text)
  * `custcol_z_side_rack_port` (Free-Form Text)
  * `custcol_fiber_media_type` (List/Record)
  * `custcol_provisioning_sla_date` (Date)
  * `custcol_provisioned_wo_ref` (List/Record: `Data Center Work Order`)

### Central Configuration Custom Record (`customrecord_provisioning_config`)

| Field ID | Type | Purpose |
| :--- | :--- | :--- |
| `custrecord_cfg_noc_email_author` | List/Record (`Employee`) | Sender ID for NOC dispatch emails. |
| `custrecord_cfg_noc_queue_email` | Email Address | Target NOC ticketing queue address. |
| `custrecord_cfg_bulk_mr_script_id` | Free-Form Text | Map/Reduce Script ID for bulk order fallback. |
| `custrecord_cfg_bulk_mr_deploy_id` | Free-Form Text | Map/Reduce Deployment ID for bulk order fallback. |

---

## Local Testing

```bash
npm run test
```
Runs Jest unit tests verifying port validation rules, state-transition guards, idempotency filters, record creation, and task offloading without requiring a live NetSuite sandbox.
