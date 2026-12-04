/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * @description Domain service for validating Cross-Connect Sales Order lines and extracting
 * unprovisioned Work Order payloads. Shared by User Event and Map/Reduce scripts.
 */

define(['N/error'], (nsError) => {

    const SALES_ORDER_FIELDS = {
        ORDER_STATUS: 'orderstatus',
        STATUS_PENDING_FULFILLMENT: 'B',
        TRAN_ID: 'tranid',
        ENTITY: 'entity',
        LOCATION: 'location',
        ITEM_SUBLIST: 'item',
        LINE_ITEM: 'item',
        LINE_REQUIRES_PROVISIONING: 'custcol_requires_noc_provisioning',
        LINE_A_SIDE_RACK: 'custcol_a_side_rack_port',
        LINE_Z_SIDE_RACK: 'custcol_z_side_rack_port',
        LINE_MEDIA_TYPE: 'custcol_fiber_media_type',
        LINE_SLA_DATE: 'custcol_provisioning_sla_date',
        LINE_WORK_ORDER_REF: 'custcol_provisioned_wo_ref'
    };

    const DC_WORK_ORDER_RECORD = {
        TYPE: 'customrecord_datacenter_work_order',
        SALES_ORDER: 'custrecord_wo_sales_order',
        CUSTOMER: 'custrecord_wo_customer',
        FACILITY: 'custrecord_wo_facility',
        ITEM: 'custrecord_wo_service_item',
        A_SIDE_PORT: 'custrecord_wo_a_side_port',
        Z_SIDE_PORT: 'custrecord_wo_z_side_port',
        MEDIA_TYPE: 'custrecord_wo_media_type',
        SLA_DUE_DATE: 'custrecord_wo_sla_due_date'
    };

    /**
     * Throws a blocking user error if any Cross-Connect line is missing A-Side or Z-Side rack ports.
     */
    const validateCrossConnectPorts = (salesOrderRecord) => {
        const lineCount = salesOrderRecord.getLineCount({ sublistId: SALES_ORDER_FIELDS.ITEM_SUBLIST });

        for (let i = 0; i < lineCount; i++) {
            const requiresProvisioning = salesOrderRecord.getSublistValue({
                sublistId: SALES_ORDER_FIELDS.ITEM_SUBLIST,
                fieldId: SALES_ORDER_FIELDS.LINE_REQUIRES_PROVISIONING,
                line: i
            });

            if (!requiresProvisioning) {
                continue;
            }

            const aSidePort = salesOrderRecord.getSublistValue({
                sublistId: SALES_ORDER_FIELDS.ITEM_SUBLIST,
                fieldId: SALES_ORDER_FIELDS.LINE_A_SIDE_RACK,
                line: i
            });

            const zSidePort = salesOrderRecord.getSublistValue({
                sublistId: SALES_ORDER_FIELDS.ITEM_SUBLIST,
                fieldId: SALES_ORDER_FIELDS.LINE_Z_SIDE_RACK,
                line: i
            });

            if (!aSidePort || !zSidePort) {
                throw nsError.create({
                    name: 'MISSING_CROSS_CONNECT_PORTS',
                    message: `Line ${i + 1} requires Cross-Connect provisioning, but is missing an A-Side or Z-Side Rack Port.`,
                    notifyOff: true
                });
            }
        }
    };

    /**
     * Returns true only when a Sales Order transitions from any prior state into Pending Fulfillment ('B').
     */
    const isNewlyApprovedOrder = (context) => {
        if (context.type !== context.UserEventType.CREATE && context.type !== context.UserEventType.EDIT) {
            return false;
        }

        const newStatus = context.newRecord.getValue({ fieldId: SALES_ORDER_FIELDS.ORDER_STATUS });
        const oldStatus = context.oldRecord ? context.oldRecord.getValue({ fieldId: SALES_ORDER_FIELDS.ORDER_STATUS }) : null;

        return newStatus === SALES_ORDER_FIELDS.STATUS_PENDING_FULFILLMENT &&
               oldStatus !== SALES_ORDER_FIELDS.STATUS_PENDING_FULFILLMENT;
    };

    /**
     * Scans Sales Order lines and builds Work Order field payloads for unprovisioned Cross-Connects.
     */
    const extractUnprovisionedLines = (salesOrderRecord) => {
        const lineCount = salesOrderRecord.getLineCount({ sublistId: SALES_ORDER_FIELDS.ITEM_SUBLIST });
        const customerId = salesOrderRecord.getValue({ fieldId: SALES_ORDER_FIELDS.ENTITY });
        const facilityId = salesOrderRecord.getValue({ fieldId: SALES_ORDER_FIELDS.LOCATION });
        const pendingLines = [];

        for (let i = 0; i < lineCount; i++) {
            const requiresProvisioning = salesOrderRecord.getSublistValue({
                sublistId: SALES_ORDER_FIELDS.ITEM_SUBLIST,
                fieldId: SALES_ORDER_FIELDS.LINE_REQUIRES_PROVISIONING,
                line: i
            });

            if (!requiresProvisioning) {
                continue;
            }

            const existingWorkOrder = salesOrderRecord.getSublistValue({
                sublistId: SALES_ORDER_FIELDS.ITEM_SUBLIST,
                fieldId: SALES_ORDER_FIELDS.LINE_WORK_ORDER_REF,
                line: i
            });

            if (existingWorkOrder) {
                continue;
            }

            pendingLines.push({
                lineIndex: i,
                workOrderFields: {
                    [DC_WORK_ORDER_RECORD.SALES_ORDER]: salesOrderRecord.id,
                    [DC_WORK_ORDER_RECORD.CUSTOMER]: customerId,
                    [DC_WORK_ORDER_RECORD.FACILITY]: facilityId,
                    [DC_WORK_ORDER_RECORD.ITEM]: salesOrderRecord.getSublistValue({ sublistId: SALES_ORDER_FIELDS.ITEM_SUBLIST, fieldId: SALES_ORDER_FIELDS.LINE_ITEM, line: i }),
                    [DC_WORK_ORDER_RECORD.A_SIDE_PORT]: salesOrderRecord.getSublistValue({ sublistId: SALES_ORDER_FIELDS.ITEM_SUBLIST, fieldId: SALES_ORDER_FIELDS.LINE_A_SIDE_RACK, line: i }),
                    [DC_WORK_ORDER_RECORD.Z_SIDE_PORT]: salesOrderRecord.getSublistValue({ sublistId: SALES_ORDER_FIELDS.ITEM_SUBLIST, fieldId: SALES_ORDER_FIELDS.LINE_Z_SIDE_RACK, line: i }),
                    [DC_WORK_ORDER_RECORD.MEDIA_TYPE]: salesOrderRecord.getSublistValue({ sublistId: SALES_ORDER_FIELDS.ITEM_SUBLIST, fieldId: SALES_ORDER_FIELDS.LINE_MEDIA_TYPE, line: i }),
                    [DC_WORK_ORDER_RECORD.SLA_DUE_DATE]: salesOrderRecord.getSublistValue({ sublistId: SALES_ORDER_FIELDS.ITEM_SUBLIST, fieldId: SALES_ORDER_FIELDS.LINE_SLA_DATE, line: i })
                }
            });
        }

        return pendingLines;
    };

    return {
        SALES_ORDER_FIELDS,
        DC_WORK_ORDER_RECORD,
        validateCrossConnectPorts,
        isNewlyApprovedOrder,
        extractUnprovisionedLines
    };
});
