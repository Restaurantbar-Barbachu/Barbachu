/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-25613826'], (function (workbox) { 'use strict';

  importScripts("/sw-push.js");
  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "sw-push.js",
    "revision": "dc323e17887d81fa9b0519e74329e682"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "f684aae002a67d8c6896d84cd76e24a2"
  }, {
    "url": "pwa-512x512.png",
    "revision": "e7bef5fafa202070c52993e550b4e7df"
  }, {
    "url": "pwa-192x192.png",
    "revision": "ab0603ea080cf6f883d1fc2aa02dac1e"
  }, {
    "url": "og-image.png",
    "revision": "1e8506485bb214c54bf733d452cfef43"
  }, {
    "url": "manifest.json",
    "revision": "f55a7f118eab69c0c920a6bdb2bb52c6"
  }, {
    "url": "index.html",
    "revision": "e0751f426e01c6f317f3cc6eb925d55f"
  }, {
    "url": "icon.svg",
    "revision": "69c35446e8b30da1168aa8b101f12672"
  }, {
    "url": "favicon.ico",
    "revision": "18485d628e2cf5165de10f322d23a1bd"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "b188e12ba0c39f56c36d46281fb552b0"
  }, {
    "url": "assets/web-aZ3B-1G9.js",
    "revision": null
  }, {
    "url": "assets/web-CvU0PV2T.js",
    "revision": null
  }, {
    "url": "assets/trending-up-DZ3_L1Lf.js",
    "revision": null
  }, {
    "url": "assets/react-vendor-Dy49VTcc.js",
    "revision": null
  }, {
    "url": "assets/motion-B2rdnMq2.js",
    "revision": null
  }, {
    "url": "assets/index-DW6lJnYn.css",
    "revision": null
  }, {
    "url": "assets/index-C5YP3pNe.js",
    "revision": null
  }, {
    "url": "assets/firebase-CXgYmFT5.js",
    "revision": null
  }, {
    "url": "assets/charts-BAgWcAKv.js",
    "revision": null
  }, {
    "url": "assets/capacitor-CHBTDJI_.js",
    "revision": null
  }, {
    "url": "assets/arrow-right-V_RSLBLD.js",
    "revision": null
  }, {
    "url": "assets/SalesDashboard-BX0EqoTZ.js",
    "revision": null
  }, {
    "url": "assets/PosView-C0D1vA1x.js",
    "revision": null
  }, {
    "url": "assets/PosDashboardPanel-BarMID06.js",
    "revision": null
  }, {
    "url": "assets/PosAnalyticsDashboard-DBMZ2GpN.js",
    "revision": null
  }, {
    "url": "assets/OrderHistoryView-DMKoABJy.js",
    "revision": null
  }, {
    "url": "assets/InventoryManagementView-BHMELWLt.js",
    "revision": null
  }, {
    "url": "assets/AdminDashboard-fnLxyLe1.js",
    "revision": null
  }, {
    "url": "assets/aistudio/plugin_4c338db8.json",
    "revision": null
  }, {
    "url": "assets/aistudio/plugin_248057b7.json",
    "revision": null
  }, {
    "url": "assets/aistudio/marketplace_4a737916.json",
    "revision": null
  }, {
    "url": "assets/aistudio/marketplace_16b2bd19.json",
    "revision": null
  }, {
    "url": "assets/aistudio/IMG_1929_72ab2f84.png",
    "revision": null
  }, {
    "url": "assets/aistudio/IMG_1928_edac5e9d.png",
    "revision": null
  }, {
    "url": "assets/aistudio/IMG_1927_c7e0c0ef.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "b188e12ba0c39f56c36d46281fb552b0"
  }, {
    "url": "favicon.ico",
    "revision": "18485d628e2cf5165de10f322d23a1bd"
  }, {
    "url": "icon.svg",
    "revision": "69c35446e8b30da1168aa8b101f12672"
  }, {
    "url": "manifest.json",
    "revision": "f55a7f118eab69c0c920a6bdb2bb52c6"
  }, {
    "url": "pwa-192x192.png",
    "revision": "ab0603ea080cf6f883d1fc2aa02dac1e"
  }, {
    "url": "pwa-512x512.png",
    "revision": "e7bef5fafa202070c52993e550b4e7df"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "f684aae002a67d8c6896d84cd76e24a2"
  }, {
    "url": "sw-push.js",
    "revision": "dc323e17887d81fa9b0519e74329e682"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//, /^\/node_modules\//, /\/@vite/, /\/@fs\//, /\/@id\//, /\/src\//, /\.[a-zA-Z0-9]+(\?.*)?$/]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-stylesheets",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-webfonts",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 30,
      maxAgeSeconds: 31536000
    })]
  }), 'GET');

}));
