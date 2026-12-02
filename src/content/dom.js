// Tiny DOM helpers. Strings are only ever inserted with textContent or setAttribute.

const svgNamespaces = new WeakMap();

/**
 * The SVG namespace URI, read from the HTML parser so no URL literal is needed in the source.
 * @param {Document} doc
 * @returns {string}
 */
export function svgNamespace(doc) {
  let ns = svgNamespaces.get(doc);
  if (!ns) {
    const parsed = new doc.defaultView.DOMParser().parseFromString('<svg></svg>', 'text/html');
    ns = parsed.body.firstChild.namespaceURI;
    svgNamespaces.set(doc, ns);
  }
  return ns;
}

function apply(node, attrs) {
  if (attrs) {
    for (const key of Object.keys(attrs)) {
      const value = attrs[key];
      if (value !== undefined && value !== null && value !== false) node.setAttribute(key, String(value));
    }
  }
  return node;
}

/**
 * Creates an HTML element.
 * @param {Document} doc
 * @param {string} tag
 * @param {Object<string, string|number|boolean>} [attrs] Attributes. false, null and undefined are skipped.
 * @param {string} [text] Text content.
 * @returns {HTMLElement}
 */
export function el(doc, tag, attrs, text) {
  const node = apply(doc.createElement(tag), attrs);
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Creates an SVG element.
 * @param {Document} doc
 * @param {string} tag
 * @param {Object<string, string|number|boolean>} [attrs] Attributes.
 * @param {string} [text] Text content.
 * @returns {SVGElement}
 */
export function svg(doc, tag, attrs, text) {
  const node = apply(doc.createElementNS(svgNamespace(doc), tag), attrs);
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Sets attributes on an existing node.
 * @param {Element} node
 * @param {Object<string, string|number|boolean>} attrs
 * @returns {Element}
 */
export function setAttrs(node, attrs) {
  return apply(node, attrs);
}
