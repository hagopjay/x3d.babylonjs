// Copies the demo page and its scene next to the embed bundle: dist-embed/index.html opens from disk or any static host.
import fs from 'node:fs';
fs.mkdirSync('dist-embed/scenes', { recursive: true });
fs.copyFileSync('examples/embed.html', 'dist-embed/index.html');
fs.copyFileSync('examples/scenes/demo.x3d', 'dist-embed/scenes/demo.x3d');
fs.mkdirSync('dist-embed/vendor', { recursive: true }); // loaded on demand, for .glb Inlines
fs.copyFileSync('node_modules/babylonjs-loaders/babylonjs.loaders.min.js', 'dist-embed/vendor/babylonjs.loaders.min.js');
console.log('embed demo: dist-embed/index.html');
