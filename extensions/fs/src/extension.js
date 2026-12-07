/*---------------------------------------------------------------------------------------------
-  Copyright (c) Microsoft Corporation. All rights reserved.
-  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
//@ts-check
const vscode = require('vscode');

//#region - FS Implementation -
/**
 * @implements {vscode.FileStat}
 */
class File {
	/** @type {vscode.FileType} */
	type;
	/** @type {number} */
	ctime;
	/** @type {number} */
	mtime;
	/** @type {number} */
	size;

	/** @type {string} */
	name;
	/** @type {Uint8Array | undefined} */
	data;

	/**
	 * @param {string} name
	 */
	constructor(name) {
		this.type = vscode.FileType.File;
		this.ctime = Date.now();
		this.mtime = Date.now();
		this.size = 0;
		this.name = name;
	}
}

/**
 * @implements {vscode.FileStat}
 */
class Directory {
	/** @type {vscode.FileType} */
	type;
	/** @type {number} */
	ctime;
	/** @type {number} */
	mtime;
	/** @type {number} */
	size;

	/** @type {string} */
	name;
	/** @type {Map<string, File | Directory>} */
	entries;

	/**
	 * @param {string} name
	 */
	constructor(name) {
		this.type = vscode.FileType.Directory;
		this.ctime = Date.now();
		this.mtime = Date.now();
		this.size = 0;
		this.name = name;
		this.entries = new Map();
	}
}

/**
 * @typedef {File | Directory} Entry
 */

/**
 * @implements {vscode.FileSystemProvider}
 */
class MemFS {
	root = new Directory('');

	// --- manage file metadata

	/**
	 * @param {vscode.Uri} uri
	 * @returns {vscode.FileStat}
	 */
	stat(uri) {
		return /** @type { Entry } */(this._lookup(uri, false));
	}

	/**
	 * @param {vscode.Uri} uri
	 * @returns {[string, vscode.FileType][]}
	 */
	readDirectory(uri) {
		const entry = this._lookupAsDirectory(uri, false);
		/** @type {[string, vscode.FileType][]} */
		const result = [];
		for (const [name, child] of entry.entries) {
			result.push([name, child.type]);
		}
		return result;
	}

	// --- manage file contents

	/**
	 * @param {vscode.Uri} uri
	 * @returns {Uint8Array}
	 */
	readFile(uri) {
		const data = this._lookupAsFile(uri, false).data;
		if (data) {
			return data;
		}
		throw vscode.FileSystemError.FileNotFound();
	}

	/**
	 * @param {vscode.Uri} uri
	 * @param {Uint8Array} content
	 * @param {{ create: boolean, overwrite: boolean }} options
	 * @returns {void}
	 */
	writeFile(uri, content, options) {
		const basename = /** @type {string} */ (uri.path.split('/').pop());
		const parent = this._lookupParentDirectory(uri);
		let entry = parent.entries.get(basename);
		if (entry instanceof Directory) {
			throw vscode.FileSystemError.FileIsADirectory(uri);
		}
		if (!entry && !options.create) {
			throw vscode.FileSystemError.FileNotFound(uri);
		}
		if (entry && options.create && !options.overwrite) {
			throw vscode.FileSystemError.FileExists(uri);
		}
		if (!entry) {
			entry = new File(basename);
			parent.entries.set(basename, entry);
			this._fireSoon({ type: vscode.FileChangeType.Created, uri });
		}
		entry.mtime = Date.now();
		entry.size = content.byteLength;
		entry.data = content;

		this._fireSoon({ type: vscode.FileChangeType.Changed, uri });
	}

	// --- manage files/folders

	/**
	 * @param {vscode.Uri} oldUri
	 * @param {vscode.Uri} newUri
	 * @param {{ overwrite: boolean }} options
	 * @returns {void}
	 */
	rename(oldUri, newUri, options) {

		if (!options.overwrite && this._lookup(newUri, true)) {
			throw vscode.FileSystemError.FileExists(newUri);
		}

		const entry = /** @type { Entry } */(this._lookup(oldUri, false));

		const oldParent = this._lookupParentDirectory(oldUri);

		const newParent = this._lookupParentDirectory(newUri);
		const newName = /** @type {string} */ (newUri.path.split('/').pop());

		oldParent.entries.delete(entry.name);
		entry.name = newName;
		newParent.entries.set(newName, entry);

		this._fireSoon(
			{ type: vscode.FileChangeType.Deleted, uri: oldUri },
			{ type: vscode.FileChangeType.Created, uri: newUri }
		);
	}

	/**
	 * @param {vscode.Uri} uri
	 * @returns {void}
	 */
	delete(uri) {
		const dirname = uri.with({ path: uri.path.substring(0, uri.path.lastIndexOf('/')) });
		const basename = /** @type {string} */ (uri.path.split('/').pop());
		const parent = this._lookupAsDirectory(dirname, false);
		if (!parent.entries.has(basename)) {
			throw vscode.FileSystemError.FileNotFound(uri);
		}
		parent.entries.delete(basename);
		parent.mtime = Date.now();
		parent.size -= 1;
		this._fireSoon({ type: vscode.FileChangeType.Changed, uri: dirname }, { uri, type: vscode.FileChangeType.Deleted });
	}

	/**
	 * @param {vscode.Uri} uri
	 * @returns {void}
	 */
	createDirectory(uri) {
		const basename = /** @type {string} */ (uri.path.split('/').pop());
		const dirname = uri.with({ path: uri.path.substring(0, uri.path.lastIndexOf('/')) });
		const parent = this._lookupAsDirectory(dirname, false);

		const entry = new Directory(basename);
		parent.entries.set(entry.name, entry);
		parent.mtime = Date.now();
		parent.size += 1;
		this._fireSoon({ type: vscode.FileChangeType.Changed, uri: dirname }, { type: vscode.FileChangeType.Created, uri });
	}

	// --- lookup

	/**
	 * @private
	 * @param {vscode.Uri} uri
	 * @param {boolean} silent
	 * @returns {Entry | undefined}
	 */
	_lookup(uri, silent) {
		const parts = uri.path.split('/');
		/** @type {Entry} */
		let entry = this.root;
		for (const part of parts) {
			if (!part) {
				continue;
			}
			/** @type {Entry | undefined} */
			let child;
			if (entry instanceof Directory) {
				child = entry.entries.get(part);
			}
			if (!child) {
				if (!silent) {
					throw vscode.FileSystemError.FileNotFound(uri);
				} else {
					return undefined;
				}
			}
			entry = child;
		}
		return entry;
	}

	/**
	 * @private
	 * @param {vscode.Uri} uri
	 * @param {boolean} silent
	 * @returns {Directory}
	 */
	_lookupAsDirectory(uri, silent) {
		const entry = this._lookup(uri, silent);
		if (entry instanceof Directory) {
			return entry;
		}
		throw vscode.FileSystemError.FileIsADirectory(uri);
	}

	/**
	 * @private
	 * @param {vscode.Uri} uri
	 * @param {boolean} silent
	 * @returns {File}
	 */
	_lookupAsFile(uri, silent) {
		const entry = this._lookup(uri, silent);
		if (entry instanceof File) {
			return entry;
		}
		throw vscode.FileSystemError.FileIsADirectory(uri);
	}

	/**
	 * @private
	 * @param {vscode.Uri} uri
	 * @returns {Directory}
	 */
	_lookupParentDirectory(uri) {
		const dirname = uri.with({ path: uri.path.substring(0, uri.path.lastIndexOf('/')) });
		return this._lookupAsDirectory(dirname, false);
	}

	// --- manage file events

	/** @private @type {vscode.EventEmitter<vscode.FileChangeEvent[]>} */
	_emitter = new vscode.EventEmitter();
	/** @private @type {vscode.FileChangeEvent[]} */
	_bufferedEvents = [];
	/** @private @type {ReturnType<typeof setTimeout> | undefined} */
	_fireSoonHandle;

	/** @type {vscode.Event<vscode.FileChangeEvent[]>} */
	onDidChangeFile = this._emitter.event;

	/**
	 * @param {vscode.Uri} _resource
	 * @returns {vscode.Disposable}
	 */
	watch(_resource) {
		// ignore, fires for all changes...
		return new vscode.Disposable(() => { });
	}

	/**
	 * @private
	 * @param {...vscode.FileChangeEvent} events
	 * @returns {void}
	 */
	_fireSoon(...events) {
		this._bufferedEvents.push(...events);

		if (this._fireSoonHandle) {
			clearTimeout(this._fireSoonHandle);
		}

		this._fireSoonHandle = setTimeout(() => {
			this._emitter.fire(this._bufferedEvents);
			this._bufferedEvents.length = 0;
		}, 5);
	}
}
//#endregion

/** @typedef {{ [ key: string ]: string | tree }} tree */

/**
 * @param {MemFS} memFS 
 * @param {vscode.Uri} dir 
 * @param {tree} tree 
 */
const injectIntoFs = (memFS, dir, tree) =>
	Object.entries(tree).map(([ key, value ]) => {
		const uri = vscode.Uri.joinPath(dir, key);
		if (typeof value === 'object') {
			memFS.createDirectory(uri);
			injectIntoFs(memFS, uri, value);
		} else {
			memFS.writeFile(
				uri, encoder.encode(value),
				{ create: true, overwrite: true }
			);
		}
	});

const encoder = new TextEncoder();

/**
 * @param {vscode.ExtensionContext} context
 */
exports.activate = context => {
	console.log(vscode.workspace.getConfiguration());

	const memFs = new MemFS();
	injectIntoFs(memFs, vscode.Uri.parse('memfs:/'), {
		'project': {
			'src': {
				'main.lv': 'Console.Log("Hello world!");',
			},
			'project.json':
				'{\n' +
				'	"name": "Project",\n' +
				'	"aliases": {\n' +
				'		"@": "./src/"\n' +
				'	}\n' +
				'}'
		}
	});

	context.subscriptions.push(vscode.workspace.registerFileSystemProvider('memfs', memFs, { isCaseSensitive: true }));
};