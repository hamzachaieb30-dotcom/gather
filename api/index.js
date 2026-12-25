'use strict';

/* Vercel Function entry point. vercel.json rewrites every /api/* request to this function;
   the router in ./_server/app.js reads the original URL. */

module.exports = require('./_server/app').handle;
