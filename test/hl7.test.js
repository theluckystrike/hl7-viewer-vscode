'use strict';
// Unit tests for HL7 v2 Message Viewer: MSH/PID/OBR/OBX parsing, custom delimiters, PHI tagging,
// Safe Harbor de-identification, batch validation, JSON & R4 FHIR Bundle export, ViewModel, CSP, and Pro 1-free-try enforcement.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {
  isPhiField,
  parseHl7,
  deidentifyHl7,
  buildValidationMarkdown,
  buildMessagesJson,
  buildFhirBundleJson,
} = require('../src/hl7');
const { Hl7ViewModel } = require('../src/view');
const { editorHtml } = require('../src/html');
const { createPro, TRIES, TRIAL_KEY } = require('../src/pro');

test('parseHl7 parses sample.hl7 with MSH, PID, PV1, OBR, OBX, NTE, DG1 and AL1 segments', () => {
  const buf = fs.readFileSync(path.join(__dirname, '..', 'samples', 'sample.hl7'));
  const p = parseHl7(buf);
  assert.equal(p.stats.messageCount, 1);
  assert.equal(p.stats.segmentCount, 10);
  assert.equal(p.stats.errorCount, 0);
  assert.equal(p.stats.warningCount, 0);
  assert.ok(p.stats.phiFieldCount >= 7);
  assert.equal(p.messages[0].messageType, 'ORU^R01^ORU_R01');
  assert.equal(p.messages[0].controlId, 'MSG-20261124-001');
  assert.equal(p.messages[0].version, '2.5.1');
  assert.equal(isPhiField('PID', 5), true);
  assert.equal(isPhiField('PID', 19), true);
  assert.equal(isPhiField('OBX', 5), false);
});

test('parseHl7 handles multi-message batch and flags missing required fields and duplicate control IDs', () => {
  const raw = [
    'MSH|^~\\&|APP1|FAC1|APP2|FAC2|202611241000||ADT^A01|CTRL-1|P|2.4',
    'PID|1|||', // missing PID-3 (error) and PID-5 (warning)
    'OBR|1|ORD1||', // missing OBR-4 (error)
    'OBX|1|NM|2345-7^Glucose||NOT_A_NUM|mg/dL', // non-numeric NM (warning)
    'MSH|^~\\&|APP1|FAC1|APP2|FAC2|202611241005||ADT^A08|CTRL-1|P|2.4', // duplicate CTRL-1 (warning)
    'PID|1||MRN-2||SMITH^BOB||19700101|M',
  ].join('\r');
  const p = parseHl7(raw);
  assert.equal(p.stats.messageCount, 2);
  assert.equal(p.stats.segmentCount, 6);
  assert.ok(p.stats.errorCount >= 2);
  assert.ok(p.stats.warningCount >= 3);
  assert.ok(p.findings.some((f) => f.field === 'PID-3' && f.severity === 'error'));
  assert.ok(p.findings.some((f) => f.field === 'OBR-4' && f.severity === 'error'));
  assert.ok(p.findings.some((f) => f.field === 'MSH-10' && f.finding.includes('Duplicate')));
  assert.ok(p.findings.some((f) => f.field === 'OBX-5' && f.severity === 'warning'));
});

test('deidentifyHl7 masks HIPAA Safe Harbor PHI fields while preserving clinical OBX data', () => {
  const buf = fs.readFileSync(path.join(__dirname, '..', 'samples', 'sample.hl7'));
  const p = parseHl7(buf);
  const res = deidentifyHl7(p);
  assert.ok(res.redactions.length >= 7);
  assert.ok(!res.hl7Text.includes('DOE^JANE'));
  assert.ok(!res.hl7Text.includes('123-45-6789'));
  assert.ok(!res.hl7Text.includes('MRN-884120'));
  assert.ok(!res.hl7Text.includes('742 EVERGREEN'));
  assert.ok(res.hl7Text.includes('REDACTED^PATIENT'));
  assert.ok(res.hl7Text.includes('19840101')); // year-only preserved
  assert.ok(res.hl7Text.includes('2345-7^Glucose^LN||94|mg/dL')); // clinical value intact
  assert.ok(res.markdown.includes('# HL7 v2 PHI De-identification Preview Report'));
});

test('JSON, R4 FHIR Bundle and batch validation Markdown builders emit valid structures', () => {
  const buf = fs.readFileSync(path.join(__dirname, '..', 'samples', 'sample.hl7'));
  const p = parseHl7(buf);
  const rawJson = JSON.parse(buildMessagesJson(p, 'sample.hl7'));
  assert.equal(rawJson.messages.length, 1);
  assert.equal(rawJson.messages[0].segments.length, 10);

  const fhir = JSON.parse(buildFhirBundleJson(p, 'sample.hl7'));
  assert.equal(fhir.resourceType, 'Bundle');
  const types = fhir.entry.map((e) => e.resource.resourceType);
  assert.ok(types.includes('Patient'));
  assert.ok(types.includes('Encounter'));
  assert.ok(types.includes('DiagnosticReport'));
  assert.ok(types.includes('Observation'));
  assert.ok(types.includes('Condition'));
  assert.ok(types.includes('AllergyIntolerance'));

  const md = buildValidationMarkdown([{ fileName: 'sample.hl7', parsed: p }]);
  assert.ok(md.includes('# HL7 v2 Batch Validation Report'));
  assert.ok(md.includes('Files checked: 1'));
  assert.ok(md.includes('All required segment and field checks passed.'));
});

test('Hl7ViewModel filters by segment type, message and text and returns detail', () => {
  const buf = fs.readFileSync(path.join(__dirname, '..', 'samples', 'sample.hl7'));
  const vm = new Hl7ViewModel(parseHl7(buf), 'sample.hl7', buf.length);
  assert.equal(vm.totalCount(), 10);
  assert.equal(vm.setFilter({ segment: 'OBX' }), 3);
  assert.equal(vm.setFilter({ text: 'Creatinine' }), 1);
  assert.equal(vm.detail(2).type, 'PID');
});

test('editorHtml emits strict nonce CSP', () => {
  const html = editorHtml({ cspSource: 'https://test', script: 'v.js', styleUri: 'v.css', title: 's.hl7', showSupportLinks: true, nonce: 'n1' });
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes("script-src 'nonce-n1'"));
});

test('Pro A-then-B-then-C 1-free-try enforcement', async () => {
  assert.equal(TRIES, 1);
  const store = new Map();
  const requireCalls = [];
  let statusMsg = '';
  const fakeVscode = {
    EventEmitter: class {
      constructor() { this.ls = []; this.event = (fn) => { this.ls.push(fn); return { dispose() {} }; }; }
      fire(v) { this.ls.forEach((fn) => fn(v)); }
      dispose() {}
    },
    window: { setStatusBarMessage(m) { statusMsg = m; } },
  };
  const fakeLic = {
    isPro: () => false,
    requirePro: async (title, opts) => { requireCalls.push({ title, opts }); return false; },
  };
  const context = {
    subscriptions: [],
    globalState: { get: (k) => store.get(k), update: async (k, v) => { store.set(k, v); } },
  };
  const pro = createPro({ vscode: fakeVscode, context, license: fakeLic });

  for (const [idx, feat] of ['deidentifyPhi', 'validateBatch', 'exportFhirJson'].entries()) {
    assert.equal(pro.left(feat), 1);
    assert.equal(await pro.allowed(feat, { surface: 'toolbar' }), true);
    await pro.produced(feat);
    assert.equal(pro.left(feat), 0);
    assert.ok(statusMsg.includes('1 of 1'));
    assert.equal(await pro.allowed(feat, { surface: 'toolbar' }), false);
    assert.equal(requireCalls.length, idx + 1);
  }
  assert.deepEqual(store.get(TRIAL_KEY), { deidentifyPhi: 1, validateBatch: 1, exportFhirJson: 1 });
});
