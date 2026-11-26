'use strict';
// Pro tools for HL7 v2 Message Viewer:
//   1. deidentifyPhi: Mask HIPAA Safe Harbor PHI fields locally, write a clean .hl7 copy and open a Markdown preview.
//   2. validateBatch: Validate one HL7 file or a folder for required segments/fields and PHI counts in Markdown.
//   3. exportFhirJson: Export messages to structured JSON and an R4 FHIR Bundle summary locally.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const {
  parseHl7,
  deidentifyHl7,
  buildValidationMarkdown,
  buildMessagesJson,
  buildFhirBundleJson,
} = require('./hl7');

function uniquePath(targetPath) {
  if (!fs.existsSync(targetPath)) return targetPath;
  const dir = path.dirname(targetPath);
  const ext = path.extname(targetPath);
  const base = path.basename(targetPath, ext);
  for (let i = 1; i < 10000; i++) {
    const cand = path.join(dir, `${base}-${i}${ext}`);
    if (!fs.existsSync(cand)) return cand;
  }
  return path.join(dir, `${base}-${Date.now()}${ext}`);
}

async function resolveTargetUri(uri, provider) {
  if (uri && uri.scheme) return uri;
  if (provider && provider.active && provider.active.uri) return provider.active.uri;
  const ed = vscode.window.activeTextEditor;
  if (ed && ed.document && /\.hl7$/i.test(ed.document.uri.fsPath || ed.document.uri.path)) return ed.document.uri;
  const picked = await vscode.window.showOpenDialog({
    canSelectMany: false,
    filters: { 'HL7 v2 File': ['hl7', 'HL7'] },
    openLabel: 'Select HL7 file',
  });
  return picked && picked[0] ? picked[0] : null;
}

function listHl7FilesInDir(dirPath) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && /\.hl7$/i.test(e.name))
    .map((e) => path.join(dirPath, e.name))
    .sort();
}

function createTools({ provider, pro, reach }) {
  async function deidentifyPhi(uri, opts = {}) {
    if (!(await pro.allowed('deidentifyPhi', opts))) return undefined;
    const target = await resolveTargetUri(uri, provider);
    if (!target) return undefined;

    const targetPath = target.fsPath;
    const bytes = await vscode.workspace.fs.readFile(target);
    const parsed = parseHl7(Buffer.from(bytes));
    const result = deidentifyHl7(parsed);

    const baseName = path.basename(targetPath, path.extname(targetPath));
    const defaultOut = uniquePath(path.join(path.dirname(targetPath), `${baseName}-deidentified.hl7`));
    const saveUri = opts.outPath
      ? vscode.Uri.file(uniquePath(opts.outPath))
      : await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(defaultOut),
        filters: { 'HL7 v2 File': ['hl7'] },
        saveLabel: 'Save de-identified HL7 file',
      });
    if (!saveUri) return undefined;

    const outPath = uniquePath(saveUri.fsPath);
    fs.writeFileSync(outPath, result.hl7Text, 'utf8');
    const mdDoc = await vscode.workspace.openTextDocument({ content: result.markdown, language: 'markdown' });
    await vscode.window.showTextDocument(mdDoc, { preview: false });
    await pro.produced('deidentifyPhi');
    if (reach) reach.refresh();
    return { outPath, maskedCount: result.redactions.length };
  }

  async function validateBatch(uri, opts = {}) {
    if (!(await pro.allowed('validateBatch', opts))) return undefined;
    const target = await resolveTargetUri(uri, provider);
    if (!target) return undefined;

    const targetPath = target.fsPath;
    const isDir = target.scheme === 'file' && fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory();
    const files = isDir ? listHl7FilesInDir(targetPath) : [targetPath];
    if (!files.length) {
      vscode.window.showInformationMessage('No .hl7 files were found in this folder.');
      return undefined;
    }

    const entries = [];
    for (const f of files) {
      const buf = f === targetPath && target.scheme !== 'file'
        ? Buffer.from(await vscode.workspace.fs.readFile(target))
        : fs.readFileSync(f);
      entries.push({ fileName: path.basename(f), parsed: parseHl7(buf) });
    }
    const md = buildValidationMarkdown(entries);
    const doc = await vscode.workspace.openTextDocument({ content: md, language: 'markdown' });
    await vscode.window.showTextDocument(doc, { preview: false });
    await pro.produced('validateBatch');
    if (reach) reach.refresh();
    return { files: files.length, markdown: md };
  }

  async function exportFhirJson(uri, opts = {}) {
    if (!(await pro.allowed('exportFhirJson', opts))) return undefined;
    const target = await resolveTargetUri(uri, provider);
    if (!target) return undefined;

    const targetPath = target.fsPath;
    const bytes = await vscode.workspace.fs.readFile(target);
    const parsed = parseHl7(Buffer.from(bytes));
    const baseName = path.basename(targetPath, path.extname(targetPath));
    const defaultOut = uniquePath(path.join(path.dirname(targetPath), `${baseName}-fhir-summary.json`));
    const saveUri = opts.outPath
      ? vscode.Uri.file(uniquePath(opts.outPath))
      : await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(defaultOut),
        filters: { 'JSON file': ['json'] },
        saveLabel: 'Save FHIR summary JSON',
      });
    if (!saveUri) return undefined;

    const fhirPath = uniquePath(saveUri.fsPath);
    const dir = path.dirname(fhirPath);
    const stem = path.basename(fhirPath, '.json');
    const rawJsonPath = uniquePath(path.join(dir, `${stem}-messages.json`));

    fs.writeFileSync(fhirPath, buildFhirBundleJson(parsed, path.basename(targetPath)), 'utf8');
    fs.writeFileSync(rawJsonPath, buildMessagesJson(parsed, path.basename(targetPath)), 'utf8');

    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(fhirPath));
    await vscode.window.showTextDocument(doc, { preview: false });
    await pro.produced('exportFhirJson');
    if (reach) reach.refresh();
    return { files: [fhirPath, rawJsonPath], messages: parsed.stats.messageCount };
  }

  return { deidentifyPhi, validateBatch, exportFhirJson };
}

module.exports = { createTools, uniquePath };
