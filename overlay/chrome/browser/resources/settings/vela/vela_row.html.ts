// Part of Vela.

import {html} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import type {VelaRowElement} from './vela_row.js';

// The search of the settings looks at texts and at their search-hint.
export function getHtml(this: VelaRowElement) {
  return html`<!--_html_template_start_-->
${this.getKind_() === 'link' ? html`
  <cr-link-row label="${this.getLabel_()}" sub-label="${this.getHint_()}"
      @click="${this.onLinkClick_}">
  </cr-link-row>
` : ''}
${this.getKind_() === 'page' ? html`
  <cr-expand-button ?expanded="${this.expanded_}"
      @expanded-changed="${this.onExpandedChanged_}">
    <div>${this.getLabel_()}</div>
    <div class="hint" search-hint="${this.getFind_()}">${this.getHint_()}</div>
  </cr-expand-button>
` : ''}
${this.getKind_() === 'text' ? html`
  <div class="text">
    <div>${this.getLabel_()}</div>
    <div class="hint" search-hint="${this.getFind_()}">${this.getHint_()}</div>
  </div>
` : ''}
${this.showsFrame_() ? html`
  <iframe src="${this.getAddress_()}" title="${this.getLabel_() || this.getHint_()}"
      allow="autoplay; clipboard-write; language-detector; translator">
  </iframe>
` : ''}
<!--_html_template_end_-->`;
}
