// Copies the demo page and its scene next to the embed bundle: dist-embed/index.html opens from disk or any static host.
import fs from 'node:fs';
fs.mkdirSync('dist-embed/scenes', { recursive: true });
fs.copyFileSync('examples/embed.html', 'dist-embed/index.html');
fs.copyFileSync('examples/scenes/demo.x3d', 'dist-embed/scenes/demo.x3d');
console.log('embed demo: dist-embed/index.html');
