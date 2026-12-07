import prefixer from "postcss-prefix-selector";

/*
 * In Django every page loaded only its own stylesheet. In React all CSS is global,
 * so the two stylesheets that style generic selectors (body, *, .form-group, .stat-icon ...)
 * are scoped to their page wrapper class here. The CSS files themselves stay unchanged.
 */
const pageRoot = /^(html|body|:root)$/;

export default {
    plugins: [
        prefixer({
            prefix: ".login-page",
            includeFiles: [/login\.css$/],
            transform(prefix, selector, prefixed) {
                if (pageRoot.test(selector)) return prefix;
                if (selector === "*") return `${prefix}, ${prefix} *`;
                return prefixed;
            }
        }),
        prefixer({
            prefix: ".dashboard-page",
            includeFiles: [/dashboard\.css$/]
        })
    ]
};
