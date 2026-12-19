// The engine files read the global BABYLON that index.html's <script> sets in the browser.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const G = globalThis as any;
G.ResizeObserver ||= class { observe() {} disconnect() {} };
G.BABYLON ||= require('babylonjs');
