---
title: A site is blank
description: Why a deployed site shows a white page, and how to fix it.
---

A blank page means the browser could not run the page's scripts. Open the browser console (F12) to see which file failed. Then check the cause below.

## The page loads source files

Your `index.html` loads a file such as `/src/main.jsx` or `/src/main.tsx`. Browsers cannot run those. GenofX refuses such a deploy and says so. Fix it by setting the build command (for example `npm run build`) and the output folder the build writes (for example `dist`). If the repository has a build script and no build command is set, GenofX runs `npm run build` itself.

## A file is missing

The console shows a 404 for a file such as `/assets/index-abc.js`. The output folder does not contain that file. Check that the output folder is the one your build writes, and that the build succeeded.

## The file is served as HTML

The console shows a MIME type error. A file that should be JavaScript came back as HTML. This happens when the path is missing (GenofX answers a missing file with 404, so check the path in the HTML) or when a single-page route is loaded as a file. Check the base path of your app: a build that expects to live at `/app/` will not find its files at the root.

## Client-side routes

A framework site falls back to `index.html` for routes without a file extension. A static site does not, so `/about` is a 404 unless `about.html` or `about/index.html` exists.
