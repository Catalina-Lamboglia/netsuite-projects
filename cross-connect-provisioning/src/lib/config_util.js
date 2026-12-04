/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * @description Centralized configuration loader for Data Center Provisioning.
 * Reads from a single Configuration Custom Record and caches the result to minimize governance overhead.
 */

define([
    'N/search',
    'N/cache'
], (nsSearch, nsCache) => {

    const CONFIG_RECORD = {
        TYPE: 'customrecord_provisioning_config',
        ID: '1',
        FIELDS: {
            NOC_AUTHOR_ID: 'custrecord_cfg_noc_email_author',
            NOC_QUEUE_EMAIL: 'custrecord_cfg_noc_queue_email',
            BULK_MR_SCRIPT_ID: 'custrecord_cfg_bulk_mr_script_id',
            BULK_MR_DEPLOYMENT_ID: 'custrecord_cfg_bulk_mr_deploy_id'
        }
    };

    const CACHE_NAME = 'DC_PROVISIONING_CONFIG_CACHE';
    const CACHE_KEY = 'GLOBAL_PROVISIONING_SETTINGS';
    const CACHE_TTL_SECONDS = 3600; // 1 hour

    /**
     * Fetches global NOC provisioning settings from N/cache, falling back to a lightweight
     * search.lookupFields call (costs only 1 governance unit) on cache miss.
     */
    const getProvisioningConfig = () => {
        const configCache = nsCache.getCache({
            name: CACHE_NAME,
            scope: nsCache.Scope.PUBLIC
        });

        const cachedJson = configCache.get({
            key: CACHE_KEY,
            ttl: CACHE_TTL_SECONDS,
            loader: fetchConfigFromDatabase
        });

        return cachedJson ? JSON.parse(cachedJson) : null;
    };

    function fetchConfigFromDatabase() {
        const lookup = nsSearch.lookupFields({
            type: CONFIG_RECORD.TYPE,
            id: CONFIG_RECORD.ID,
            columns: Object.values(CONFIG_RECORD.FIELDS)
        });

        // NetSuite list/select fields return an array of [{ value, text }] in lookupFields
        const authorField = lookup[CONFIG_RECORD.FIELDS.NOC_AUTHOR_ID];
        const nocAuthorId = Array.isArray(authorField) && authorField.length > 0
            ? Number(authorField[0].value)
            : null;

        return JSON.stringify({
            nocAuthorId,
            nocQueueEmail: lookup[CONFIG_RECORD.FIELDS.NOC_QUEUE_EMAIL] || '',
            bulkMrScriptId: lookup[CONFIG_RECORD.FIELDS.BULK_MR_SCRIPT_ID] || 'customscript_bulk_provision_mr',
            bulkMrDeploymentId: lookup[CONFIG_RECORD.FIELDS.BULK_MR_DEPLOYMENT_ID] || 'customdeploy_bulk_provision_mr'
        });
    }

    return {
        getProvisioningConfig
    };
});
