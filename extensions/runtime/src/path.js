/**
 * @typedef {Object} ParsedPath
 * @property {string} root
 * @property {string} dir
 * @property {string} base
 * @property {string} ext
 * @property {string} name
 */

export class Path {
    constructor() {
        /** @type {string} */
        this.CWD = '/';
    }

    /**
     * @param {string} path
     * @returns {boolean}
     */
    isAbsolute(path) {
        return path.startsWith('/');
    }

    /**
     * @param {string} path
     * @returns {string}
     */
    dirname(path) {
        path = path.replace(/\/+$/, '');

        if (path.length === 0)
            return '.';

        const index = path.lastIndexOf('/');

        if (index === -1)
            return '.';

        if (index === 0)
            return '/';

        return path.slice(0, index);
    }

    /**
     * @param {...string} paths
     * @returns {string}
     */
    resolve(...paths) {
        /** @type {string[]} */
        const parts = [];

        for (const path of [this.CWD, ...paths]) {
            if (this.isAbsolute(path))
                parts.length = 0;

            for (const part of path.split('/')) {
                if (part === '' || part === '.')
                    continue;

                if (part === '..')
                    parts.pop();
                else
                    parts.push(part);
            }
        }

        return '/' + parts.join('/');
    }

    /**
     * @param {string} path
     * @returns {ParsedPath}
     */
    parse(path) {
        if (typeof path !== 'string')
            throw new TypeError(`The "path" argument must be of type string. Received ${typeof path}`);

        if (path.length === 0) {
            return { root: '', dir: '', base: '', ext: '', name: '' };
        }

        const isAbs = path.startsWith('/');
        const root = isAbs ? '/' : '';

        // Find end of non-slash characters from the right (ignoring trailing slashes)
        let end = path.length - 1;
        while (end >= 0 && path[end] === '/') {
            end--;
        }

        // Path consists solely of '/' characters (e.g., '/' or '///')
        if (end < 0) {
            return { root: '/', dir: '/', base: '', ext: '', name: '' };
        }

        // Find start of base name (first '/' before `end`)
        let slashIndex = -1;
        for (let i = end; i >= 0; i--) {
            if (path[i] === '/') {
                slashIndex = i;
                break;
            }
        }

        const base = path.slice(slashIndex + 1, end + 1);

        let dir;
        if (slashIndex === -1) {
            dir = '';
        } else if (slashIndex === 0) {
            dir = root;
        } else {
            dir = path.slice(0, slashIndex);
        }

        // Find extension in `base`: last '.' after index 0 (leading dotfiles like '.env' have no ext)
        let ext = '';
        let name = base;
        const dotIndex = base.lastIndexOf('.');

        if (dotIndex > 0) {
            ext = base.slice(dotIndex);
            name = base.slice(0, dotIndex);
        }

        return {
            root,
            dir,
            base,
            ext,
            name
        };
    }
}