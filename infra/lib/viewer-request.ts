// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * A CloudFront Function (cloudfront-js-2.0) for the static web app:
 * www.<domain> redirects to <domain>, and a page path without an extension,
 * such as /edit or /auth/callback, is served from the file the static export
 * wrote for it (edit.html, auth/callback.html).
 */
export const viewerRequestCode = `
function query(querystring) {
  var parts = [];
  for (var key in querystring) {
    var entry = querystring[key];
    var values = entry.multiValue ? entry.multiValue : [entry];
    for (var i = 0; i < values.length; i++) {
      parts.push(values[i].value === "" ? key : key + "=" + values[i].value);
    }
  }
  return parts.length > 0 ? "?" + parts.join("&") : "";
}

function handler(event) {
  var request = event.request;
  var host = request.headers.host ? request.headers.host.value : "";
  if (host.indexOf("www.") === 0) {
    return {
      statusCode: 301,
      statusDescription: "Moved Permanently",
      headers: {
        location: { value: "https://" + host.slice(4) + request.uri + query(request.querystring) },
      },
    };
  }
  var uri = request.uri;
  if (uri === "/") {
    return request;
  }
  if (uri.charAt(uri.length - 1) === "/") {
    uri = uri.slice(0, -1);
  }
  var name = uri.slice(uri.lastIndexOf("/") + 1);
  request.uri = name.indexOf(".") === -1 ? uri + ".html" : uri;
  return request;
}
`;
