'use strict';
module.exports = {
  prefix: 'zovoHl7',
  triesKey: 'zovoHl7.proTrial',
  slot: '#protools',
  tools: [
    { id: 'deidentifyPhi', title: 'De-identify PHI fields with preview and export', command: 'zovoHl7.deidentifyPhi' },
    { id: 'validateBatch', title: 'Validate HL7 v2 segments and required fields', command: 'zovoHl7.validateBatch' },
    { id: 'exportFhirJson', title: 'Export HL7 messages to JSON and FHIR summary', command: 'zovoHl7.exportFhirJson' },
  ],
};
