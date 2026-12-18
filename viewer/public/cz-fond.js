// Counter Zone : avec ?bg=transparent, la page de la visionneuse est transparente DÈS la première image (avant que
// l'appli démarre), pour que l'objet 3D se pose sur le fond de la carte du site sans pavé sombre.
if (new URLSearchParams(location.search).get('bg') === 'transparent') document.documentElement.classList.add('cz-transparent')
