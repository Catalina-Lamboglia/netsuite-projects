let loadedModule;
global.define = (dependencies, factory) => {
    loadedModule = factory(...dependencies.map(dep => require(dep)));
};

jest.mock('N/error', () => ({
    create: jest.fn(({ name, message }) => {
        const err = new Error(message);
        err.name = name;
        return err;
    })
}), { virtual: true });

require('../src/lib/cross_connect_service.js');

// Helper to simulate a NetSuite Record with body fields and an 'item' sublist
function createMockSalesOrder({ id = 1042, bodyFields = {}, lines = [] }) {
    return {
        id,
        getValue: jest.fn(({ fieldId }) => bodyFields[fieldId] ?? null),
        getLineCount: jest.fn(({ sublistId }) => (sublistId === 'item' ? lines.length : 0)),
        getSublistValue: jest.fn(({ sublistId, fieldId, line }) => {
            if (sublistId !== 'item' || !lines[line]) return null;
            return lines[line][fieldId] ?? null;
        })
    };
}

describe('cross_connect_service.js', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    // --- validateCrossConnectPorts Tests ---

    test('validateCrossConnectPorts passes when all Cross-Connect lines have A-Side and Z-Side ports', () => {
        const mockOrder = createMockSalesOrder({
            lines: [
                {
                    custcol_requires_noc_provisioning: true,
                    custcol_a_side_rack_port: 'CAGE-101-P01',
                    custcol_z_side_rack_port: 'MMR-02-P14'
                },
                {
                    // Non-cross-connect line (e.g., Power) should not require ports
                    custcol_requires_noc_provisioning: false
                }
            ]
        });

        expect(() => loadedModule.validateCrossConnectPorts(mockOrder)).not.toThrow();
    });

    test('validateCrossConnectPorts throws MISSING_CROSS_CONNECT_PORTS when Z-Side port is blank', () => {
        const mockOrder = createMockSalesOrder({
            lines: [
                {
                    custcol_requires_noc_provisioning: true,
                    custcol_a_side_rack_port: 'CAGE-101-P01',
                    custcol_z_side_rack_port: '' // Missing Z-Side
                }
            ]
        });

        expect(() => loadedModule.validateCrossConnectPorts(mockOrder)).toThrow(
            'Line 1 requires Cross-Connect provisioning, but is missing an A-Side or Z-Side Rack Port.'
        );
    });

    // --- isNewlyApprovedOrder Tests ---

    test('isNewlyApprovedOrder returns true on CREATE directly into Pending Fulfillment (B)', () => {
        const context = {
            type: 'create',
            UserEventType: { CREATE: 'create', EDIT: 'edit', DELETE: 'delete' },
            oldRecord: null,
            newRecord: createMockSalesOrder({ bodyFields: { orderstatus: 'B' } })
        };

        expect(loadedModule.isNewlyApprovedOrder(context)).toBe(true);
    });

    test('isNewlyApprovedOrder returns true on EDIT from Pending Approval (A) to Pending Fulfillment (B)', () => {
        const context = {
            type: 'edit',
            UserEventType: { CREATE: 'create', EDIT: 'edit', DELETE: 'delete' },
            oldRecord: createMockSalesOrder({ bodyFields: { orderstatus: 'A' } }),
            newRecord: createMockSalesOrder({ bodyFields: { orderstatus: 'B' } })
        };

        expect(loadedModule.isNewlyApprovedOrder(context)).toBe(true);
    });

    test('isNewlyApprovedOrder returns false when order was already Pending Fulfillment (prevents duplicate runs)', () => {
        const context = {
            type: 'edit',
            UserEventType: { CREATE: 'create', EDIT: 'edit', DELETE: 'delete' },
            oldRecord: createMockSalesOrder({ bodyFields: { orderstatus: 'B' } }),
            newRecord: createMockSalesOrder({ bodyFields: { orderstatus: 'B' } })
        };

        expect(loadedModule.isNewlyApprovedOrder(context)).toBe(false);
    });

    // --- extractUnprovisionedLines Tests ---

    test('extractUnprovisionedLines returns only unprovisioned Cross-Connect lines with mapped fields', () => {
        const mockOrder = createMockSalesOrder({
            id: 1042,
            bodyFields: {
                entity: 500,    // Customer ID
                location: 12    // Facility ID
            },
            lines: [
                {
                    // Line 0: Non-cross-connect item -> skip
                    item: 10,
                    custcol_requires_noc_provisioning: false
                },
                {
                    // Line 1: Cross-connect, ALREADY provisioned -> skip (idempotency)
                    item: 20,
                    custcol_requires_noc_provisioning: true,
                    custcol_a_side_rack_port: 'CAGE-1-P01',
                    custcol_z_side_rack_port: 'MMR-1-P02',
                    custcol_provisioned_wo_ref: 801
                },
                {
                    // Line 2: Cross-connect, unprovisioned -> include
                    item: 20,
                    custcol_requires_noc_provisioning: true,
                    custcol_a_side_rack_port: 'CAGE-2-P05',
                    custcol_z_side_rack_port: 'MMR-1-P09',
                    custcol_fiber_media_type: 'SMF-LC',
                    custcol_provisioning_sla_date: '2026-12-10'
                }
            ]
        });

        const result = loadedModule.extractUnprovisionedLines(mockOrder);

        expect(result).toHaveLength(1);
        expect(result[0]).toEqual({
            lineIndex: 2,
            workOrderFields: {
                custrecord_wo_sales_order: 1042,
                custrecord_wo_customer: 500,
                custrecord_wo_facility: 12,
                custrecord_wo_service_item: 20,
                custrecord_wo_a_side_port: 'CAGE-2-P05',
                custrecord_wo_z_side_port: 'MMR-1-P09',
                custrecord_wo_media_type: 'SMF-LC',
                custrecord_wo_sla_due_date: '2026-12-10'
            }
        });
    });
});
