// Hide YouTube fullscreen grid container to prevent distraction
(function () {
  'use strict';

  function hideFullscreenGrid() {
    const gridContainer = document.querySelector(
      '.ytp-fullscreen-grid-stills-container'
    );
    if (gridContainer) {
      gridContainer.style.display = 'none';
      gridContainer.style.visibility = 'hidden';
    }
  }

  // Hide immediately if already present
  hideFullscreenGrid();

  // Watch for the element to appear (YouTube is dynamic)
  const observer = new MutationObserver(() => {
    hideFullscreenGrid();
  });

  // Start observing the document body for changes
  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });

  // Also hide on any DOM mutations in case it's added dynamically
  document.addEventListener('DOMContentLoaded', hideFullscreenGrid);
})();
