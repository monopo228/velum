// Part of Vela.

import {html} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import type {VelaPagesElement} from './vela_pages.js';

export function getHtml(this: VelaPagesElement) {
  return html`<!--_html_template_start_-->
<settings-section class="cr-centered-card-container"
    page-title="$i18n{velaPages}">
  <vela-row name="speech" first></vela-row>
  <vela-row name="documents"></vela-row>
  <vela-row name="selection"></vela-row>
</settings-section>
<settings-section class="cr-centered-card-container"
    page-title="$i18n{velaPagesHelp}">
  <vela-row name="pages" first></vela-row>
</settings-section>
<!--_html_template_end_-->`;
}
