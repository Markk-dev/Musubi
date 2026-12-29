import { print } from './terrain.js';

self.onmessage = ({ data: size }) => {
  const layers = [0, 1, 2].map(i => {
    const canvas = new OffscreenCanvas(1, 1);
    return print(canvas, ...size, i).transferToImageBitmap();
  });
  self.postMessage(layers, layers);
};
