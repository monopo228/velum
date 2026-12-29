// Part of Vela. The section «Страницы и документы» of the settings.

import '../settings_page/settings_section.js';
import './vela_row.js';

import {CrLitElement} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import {getSearchManager} from '../search_settings.js';
import type {SettingsPlugin} from '../settings_main/settings_plugin.js';

import {getCss} from './vela_pages.css.js';
import {getHtml} from './vela_pages.html.js';

export class VelaPagesElement extends CrLitElement implements SettingsPlugin {
  static get is() {
    return 'vela-pages';
  }

  static override get styles() {
    return getCss();
  }

  override render() {
    return getHtml.bind(this)();
  }

  async searchContents(query: string) {
    const request = await getSearchManager().search(query, this);
    return request.getSearchResult();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'vela-pages': VelaPagesElement;
  }
}

customElements.define(VelaPagesElement.is, VelaPagesElement);
