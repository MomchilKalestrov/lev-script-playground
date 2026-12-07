/**
 * @typedef {Object.<string, string | Tree>} Tree
 */

export class RuntimeFileSystemWrapper {
    /**
     * @param {Tree} tree
     */
    constructor(tree) {
        /** @type {Tree} */
        this.tree = tree;

        /** @type {string} */
        this.CWD = '/';
    }

    /**
     * @param {string} path
     * @returns {string}
     */
    #resolve(path) {
        /** @type {string[]} */
        const parts = [];

        for (const part of (path.startsWith('/') ? path : `${this.CWD}/${path}`).split('/')) {
            if (!part || part === '.')
                continue;

            if (part === '..')
                parts.pop();
            else
                parts.push(part);
        }

        return '/' + parts.join('/');
    }

    /**
     * @param {string} path
     * @returns {Tree | string | undefined}
     */
    #get(path) {
        /** @type {Tree | string | undefined} */
        let current = this.tree;

        for (const part of this.#resolve(path).split('/').filter(Boolean)) {
            if (typeof current !== 'object' || current === null)
                return undefined;

            current = current[part];

            if (current === undefined)
                return undefined;
        }

        return current;
    }

    /**
     * @param {string} path
     * @returns {[Tree, string]}
     */
    #parent(path) {
        const parts = this.#resolve(path).split('/').filter(Boolean);
        const name = parts.pop();

        if (!name)
            throw new Error('Cannot modify filesystem root');

        /** @type {Tree} */
        let current = this.tree;

        for (const part of parts) {
            const next = current[part];

            if (next === undefined)
                throw new Error(`ENOENT: ${path}`);

            if (typeof next === 'string')
                throw new Error(`ENOTDIR: ${part}`);

            current = next;
        }

        return [current, name];
    }

    /**
     * @param {string} path
     * @returns {string}
     */
    readFileSync(path) {
        const entry = this.#get(path);

        if (entry === undefined)
            throw new Error(`ENOENT: ${path}`);

        if (typeof entry !== 'string')
            throw new Error(`EISDIR: ${path}`);

        return entry;
    }

    /**
     * @param {string} file
     * @param {string} data
     * @returns {void}
     */
    writeFileSync(file, data) {
        const [parent, name] = this.#parent(file);
        const existing = parent[name];

        if (typeof existing !== 'string' && existing !== undefined)
            throw new Error(`EISDIR: ${file}`);

        parent[name] = data;
    }

    /**
     * @param {string} file
     * @param {string} data
     * @returns {void}
     */
    appendFileSync(file, data) {
        const [parent, name] = this.#parent(file);
        const existing = parent[name];

        if (existing !== undefined && typeof existing !== 'string')
            throw new Error(`EISDIR: ${file}`);

        parent[name] = (existing ?? '') + data;
    }

    /**
     * @param {string} path
     * @param {{ recursive?: boolean }} [options]
     * @returns {void}
     */
    mkdirSync(path, options) {
        /** @type {Tree} */
        let current = this.tree;

        for (const part of this.#resolve(path).split('/').filter(Boolean)) {
            const next = current[part];

            if (typeof next === 'string')
                throw new Error(`ENOTDIR: ${part}`);

            if (next === undefined)
                current[part] = {};

            current = /** @type {Tree} */ (current[part]);
        }
    }

    /**
     * @param {string} path
     * @returns {boolean}
     */
    existsSync(path) {
        return this.#get(path) !== undefined;
    }

    /**
     * @param {string} path
     * @returns {string[]}
     */
    readdirSync(path) {
        const entry = this.#get(path);

        if (entry === undefined)
            throw new Error(`ENOENT: ${path}`);

        if (typeof entry === 'string')
            throw new Error(`ENOTDIR: ${path}`);

        return Object.keys(entry);
    }

    /**
     * @param {string} path
     * @param {{ recursive?: boolean }} [options]
     * @returns {void}
     */
    rmSync(path, options) {
        const [parent, name] = this.#parent(path);

        if (parent[name] === undefined)
            throw new Error(`ENOENT: ${path}`);

        delete parent[name];
    }

    /**
     * @param {string} from
     * @param {string} to
     * @returns {void}
     */
    cpSync(from, to) {
        const source = this.#get(from);

        if (source === undefined)
            throw new Error(`ENOENT: ${from}`);

        const [parent, name] = this.#parent(to);

        if (parent[name] !== undefined)
            throw new Error(`EEXIST: ${to}`);

        /**
         * @param {Tree | string} entry
         * @returns {Tree | string}
         */
        const clone = (entry) => {
            if (typeof entry === 'string')
                return entry;

            return Object.fromEntries(
                Object.entries(entry).map(([key, value]) => [
                    key,
                    clone(value)
                ])
            );
        };

        parent[name] = /** @type {Tree} */ (clone(source));
    }
}