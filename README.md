# HL7 v2 Message Viewer for VS Code

Open HL7 v2 healthcare message files in the editor. An `.hl7` file packs MSH, PID, PV1, OBR and OBX segments into pipe-and-caret strings (`|^~\&`), and pasting clinical logs into online decoders risks exposing Protected Health Information. This extension parses HL7 v2.3 through v2.8 messages locally with plain JavaScript, with zero PHI upload.

![HL7 v2 Message Viewer showing decoded MSH, PID, OBR and OBX segments, field table and PHI indicators](images/screenshot.png)

## What it opens

- `.hl7` single-message and batch (`FHS`, `BHS`, `MSH`) files with CR, LF or CRLF segment endings and custom MSH encoding characters. Nothing to install, nothing uploaded.

## The free part

- Segment tree and table: every message and segment (MSH, EVN, PID, NK1, PV1, ORC, OBR, OBX, DG1, AL1, IN1, NTE and Z-segments) with human-readable descriptions and key field previews.
- Field and component inspector: click any segment to inspect field indices, standard HL7 field names, component splits and HIPAA Safe Harbor PHI markers.
- Search and filter: filter segments by text, segment type or message number locally.
- Message and check summary: HL7 version, message type (`MSH-9`), control ID (`MSH-10`), PHI field count and structural findings.

## The Pro tools, with 1 free try

Pro adds the compliance and export steps: de-identify HIPAA Safe Harbor PHI fields locally with a Markdown redaction preview and clean `.hl7` export, run a batch validation report checking required MSH, PID, OBR and OBX fields across one file or a folder, or export messages to structured JSON and an R4 FHIR Bundle summary (`messages.json`, `fhir-summary.json`). Your first try of each Pro tool is free. Zovo Pro is USD 19 once, and the team licence is USD 59.

## Why not raw text

Interface troubleshooting is a check job: did `PID-3` carry the medical record number, did `OBX-5` match `OBX-2`, which fields hold PHI before sharing a bug report. Pipe-delimited lines hide field positions past field 6. A local segment viewer answers it without sending patient data off your machine.

## More tools by Zovo

See full docs and install options at [vscode.zovo.one/extensions/zovo-hl7-viewer/](https://vscode.zovo.one/extensions/zovo-hl7-viewer/), browse all Zovo VS Code extensions at [vscode.zovo.one](https://vscode.zovo.one/), or explore [Zovo Pro](https://vscode.zovo.one/pro/).
