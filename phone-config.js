/* The phone app. This page holds no study material: it is downloaded from a private repository with the owner's key. */
"use strict";
window.PHONE = (() => {
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);
  return { owner: local ? "test" : location.hostname.split(".")[0], repo: "study-data", api: local ? `${location.origin}/gh` : "https://api.github.com" };
})();
