/**
 * @NApiVersion 2.1
 * @NScriptType UserEventScript
 * @NModuleScope SameAccount
 * @description Thin User Event orchestrator for Cross-Connect validation (beforeSubmit)
 * and NOC Work Order provisioning (afterSubmit).
 */

define([
    'N/record',
    'N/runtime',
    '../lib/cross_connect_service',
    '../lib/provisioning_util',
    '../lib/config_util'
], (nsRecord, runtime, crossConnectService, provisioningUtils, configUtils) => {

    const { SALES_ORDER_FIELDS, DC_WORK_ORDER_RECORD } = crossConnectService;
    const UNITS_PER_WORK_ORDER = 35;
    const SAFETY_UNIT_BUFFER = 100;

    const beforeSubmit = (context) => {
        if (context.type !== context.UserEventType.CREATE && context.type !== context.UserEventType.EDIT) {
            return;
        }
        crossConnectService.validateCrossConnectPorts(context.newRecord);
    };

    const afterSubmit = (context) => {
        if (!crossConnectService.isNewlyApprovedOrder(context)) {
            return;
        }

        const linesToProvision = crossConnectService.extractUnprovisionedLines(context.newRecord);
        if (linesToProvision.length === 0) {
            return;
        }

        const nocConfig = configUtils.getProvisioningConfig();
        if (!nocConfig || !nocConfig.nocQueueEmail) {
            log.error('Configuration Missing', 'Central Provisioning Configuration record is incomplete.');
            return;
        }

        // Governance Circuit Breaker: Offload massive orders to Map/Reduce
        const remainingUnits = runtime.getCurrentScript().getRemainingUsage();
        if (remainingUnits - (linesToProvision.length * UNITS_PER_WORK_ORDER) < SAFETY_UNIT_BUFFER) {
            provisioningUtils.queueBulkProvisioningTask(context.newRecord.id);
            log.audit('Offloaded to Map/Reduce', `Sales Order ID ${context.newRecord.id} queued for async batch provisioning.`);
            return;
        }

        const orderNumber = context.newRecord.getValue({ fieldId: SALES_ORDER_FIELDS.TRAN_ID });

        const lineUpdates = linesToProvision.map(({ lineIndex, workOrderFields }) => {
            const workOrderId = provisioningUtils.createCustomRecord({
                recordType: DC_WORK_ORDER_RECORD.TYPE,
                fieldValues: workOrderFields
            });

            provisioningUtils.sendRecordAlertEmail({
                authorId: nocConfig.nocAuthorId,
                recipientEmail: nocConfig.nocQueueEmail,
                recordType: DC_WORK_ORDER_RECORD.TYPE,
                recordId: workOrderId,
                subject: `[NOC Provisioning] New Cross-Connect Work Order #${workOrderId} (Sales Order #${orderNumber})`,
                bodyIntro: `Sales Order #${orderNumber} has been approved for fulfillment. A new Cross-Connect Work Order (#${workOrderId}) has been queued for technician provisioning.`
            });

            return { lineIndex, value: workOrderId };
        });

        provisioningUtils.stampSublistFieldValues({
            recordType: nsRecord.Type.SALES_ORDER,
            recordId: context.newRecord.id,
            sublistId: SALES_ORDER_FIELDS.ITEM_SUBLIST,
            fieldId: SALES_ORDER_FIELDS.LINE_WORK_ORDER_REF,
            lineUpdates
        });

        log.audit('Cross-Connect Provisioning Complete', `Sales Order #${orderNumber} | Work Orders Created: ${lineUpdates.length}`);
    };

    return {
        beforeSubmit,
        afterSubmit
    };
});
