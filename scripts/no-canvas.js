// Stands in for "canvas" and "path2d", which pdf.js tries to load for drawing pages. Reading text needs neither,
// and a bundle must not load a package that happens to be installed on the user's machine.
export {};
