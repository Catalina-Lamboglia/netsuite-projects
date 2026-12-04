/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define([
    'N/record',
    'N/email',
    'N/url',
    'N/task',
    './config_util'
], (nsRecord, nsEmail, nsUrl, nsTask, configUtils) => {

    const createCustomRecord = ({ recordType, fieldValues }) => {
        if (!recordType || !fieldValues || typeof fieldValues !== 'object' || Array.isArray(fieldValues)) {
            throw new Error('createCustomRecord requires a valid recordType and key-value fieldValues object.');
        }

        const validEntries = Object.entries(fieldValues).filter(
            ([, value]) => value !== null && value !== undefined && value !== ''
        );

        if (validEntries.length === 0) {
            throw new Error('No valid non-empty field values provided');
        }

        const newRecord = nsRecord.create({
            type: recordType,
            isDynamic: true
        });

        validEntries.forEach(([fieldId, value]) => {
            newRecord.setValue({ fieldId, value });
        });

        return newRecord.save({
            enableSourcing: true,
            ignoreMandatoryFields: false
        });
    };

    const stampSublistFieldValues = ({ recordType, recordId, sublistId, fieldId, lineUpdates }) => {
        if (!lineUpdates || lineUpdates.length === 0) {
            return;
        }

        const targetRecord = nsRecord.load({
            type: recordType,
            id: recordId,
            isDynamic: false
        });

        lineUpdates.forEach(({ lineIndex, value }) => {
            targetRecord.setSublistValue({
                sublistId,
                fieldId,
                line: lineIndex,
                value
            });
        });

        targetRecord.save({
            enableSourcing: false,
            ignoreMandatoryFields: true
        });
    };

    const sendRecordAlertEmail = ({ authorId, recipientEmail, recordType, recordId, subject, bodyIntro }) => {
        const recordUrl = nsUrl.resolveRecord({
            recordType,
            recordId,
            isEditMode: false
        });

        nsEmail.send({
            author: authorId,
            recipients: recipientEmail,
            subject,
            body: `${bodyIntro}\n\nView Work Order: ${recordUrl}`
        });
    };

    const queueBulkProvisioningTask = (salesOrderId) => {
        const config = configUtils.getProvisioningConfig();

        const mrTask = nsTask.create({
            taskType: nsTask.TaskType.MAP_REDUCE,
            scriptId: config.bulkMrScriptId,
            deploymentId: config.bulkMrDeploymentId,
            params: {
                custscript_target_sales_order_id: salesOrderId
            }
        });

        return mrTask.submit();
    };

    return {
        createCustomRecord,
        stampSublistFieldValues,
        sendRecordAlertEmail,
        queueBulkProvisioningTask
    };
});
