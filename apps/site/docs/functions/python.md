---
title: Python functions
description: Write a Python function with one handler(request) and requirements.txt.
---

## A minimal function

Put this in `main.py` at the root of the repository:

    import humanize


    def handler(request):
        return {
            "status": 200,
            "headers": {"content-type": "application/json"},
            "body": {"size": humanize.naturalsize(123456789), "query": request["query"]},
        }

Add the dependency to `requirements.txt`:

    humanize==4.9.0

Create the function from the repository. GenofX detects Python because there is no `package.json` and there is a Python entry file.

## The request

`handler` receives one dictionary:

| Key | Value |
|---|---|
| `method` | `GET`, `POST` and so on |
| `path` | The path after the function URL |
| `query` | The query string, as a dictionary |
| `headers` | The request headers |
| `body` | The request body as text. Bytes when the body is binary. |

## The response

Return one of:

- a **dictionary**: `status` (default 200), `headers` (optional) and `body`. A dictionary or list body is sent as JSON.
- a **string**: sent as plain text with status 200.
- **bytes**: sent as binary with status 200.

## Dependencies

`requirements.txt` is installed at build for the Linux Python 3.12 runtime, using ready-made wheels. Pure-Python packages install without that, as a fallback. A package that only ships source and needs compiling will fail the build with a message. Pin versions so every build installs the same packages.

## Limits

A Python function runs with the same defaults as every other function: 3 seconds and 128 MB. You can raise them in the function's settings, up to 30 seconds and 1 GB.

## Entry file

GenofX looks for `main.py`, `app.py`, `handler.py`, `index.py`, `src/main.py` and `src/app.py`, in that order. Set another entry in the function's settings.
