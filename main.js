import { createRenderer } from './renderer.js';
import { initUI } from './ui.js';

function setStatus(msg) {
  const el = document.getElementById('status');
  el.textContent = msg;
  el.style.opacity = 1;
}

const viewer = createRenderer(setStatus);

initUI({
  setStatus,
  onLoadScene: (texts) => {
    viewer.loadModel(texts);
  },
});
