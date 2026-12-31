/**
 * Python functions. The user writes one function (the entry file):
 *
 *     def handler(request):
 *         # request: {"method", "path", "query", "headers", "body"}
 *         return {"status": 200, "headers": {"content-type": "application/json"}, "body": {"hello": "world"}}
 *
 * (a plain string or a bytes value is also accepted as the body; a bare string return means status 200.)
 * requirements.txt is installed at build time for the Lambda Python runtime. The backend packs the source and the
 * installed packages into one zip with a small wrapper (genofx_entry.py) that adapts the request and the response.
 */
const JSZip = require('jszip');

const RUNTIME = 'python3.12';
const HANDLER = 'genofx_entry.handler';

const WRAPPER = `"""GenofX Python runtime wrapper. Loads the function's entry file and adapts the request and response."""
import base64
import importlib.util
import json
import os

_ENTRY = os.path.join(os.path.dirname(os.path.abspath(__file__)), __ENTRY__)
_spec = importlib.util.spec_from_file_location("genofx_user_function", _ENTRY)
_module = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_module)


def handler(event, context):
    body = event.get("body")
    if body and event.get("isBase64Encoded"):
        body = base64.b64decode(body)
    request = {
        "method": event.get("httpMethod", "GET"),
        "path": event.get("path", "/"),
        "query": event.get("queryStringParameters") or {},
        "headers": event.get("headers") or {},
        "body": body,
    }
    out = _module.handler(request)
    if out is None or isinstance(out, (str, bytes, bytearray)):
        out = {"status": 200, "body": out if out is not None else ""}
    if not isinstance(out, dict):
        out = {"status": 200, "body": out}
    status = int(out.get("status", out.get("statusCode", 200)))
    headers = dict(out.get("headers") or {})
    raw = out.get("body", "")
    is_b64 = False
    if isinstance(raw, (bytes, bytearray)):
        raw = base64.b64encode(bytes(raw)).decode()
        is_b64 = True
        headers.setdefault("content-type", "application/octet-stream")
    elif isinstance(raw, (dict, list)):
        raw = json.dumps(raw)
        headers.setdefault("content-type", "application/json")
    else:
        headers.setdefault("content-type", "text/plain; charset=utf-8")
    response = {"statusCode": status, "headers": headers, "body": raw}
    if is_b64:
        response["isBase64Encoded"] = True
    return response
`;

/** The wrapper with the entry file's path filled in (a Python string literal). */
function wrapperFor(entry) {
  const safe = String(entry).replace(/\\/g, '/').replace(/"/g, '');
  return WRAPPER.replace('__ENTRY__', JSON.stringify(safe));
}

/**
 * Zip the function: the files of the artifact (source and installed packages) plus the wrapper, at the zip root.
 * `files` are { path, content: Buffer }. Returns a Buffer.
 */
async function buildPythonZip(files, entry) {
  const zip = new JSZip();
  for (const f of files) zip.file(f.path, f.content);
  zip.file('genofx_entry.py', wrapperFor(entry));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

module.exports = { buildPythonZip, wrapperFor, RUNTIME, HANDLER };
