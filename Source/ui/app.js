(() => {
    "use strict";

    const RELATION_COLORS = [
        "#38bdf8",
        "#34d399",
        "#fbbf24",
        "#a78bfa",
        "#fb7185",
        "#22d3ee",
        "#f97316",
        "#818cf8",
    ];

    const TABLE_ACCENTS = [
        "#38bdf8", "#818cf8", "#34d399", "#fbbf24", "#fb7185", "#22d3ee", "#a78bfa", "#f97316",
    ];

    const state = {
        config: { host: "127.0.0.1", port: 44444, user: "root", password: "" },
        currentSchema: "",
        focusedTable: "",
        model: { tables: [], relations: [] },
        positions: {},
        pan: { x: 80, y: 90 },
        zoom: 1,
        snapToGrid: false,
        gridSize: 20,
        searchQuery: "",
    };

    const viewport = document.getElementById("viewport");
    const canvas = document.getElementById("canvas");
    const tablesLayer = document.getElementById("tablesLayer");
    const relationsLayer = document.getElementById("relationsLayer");
    const connBadge = document.getElementById("connBadge");
    const connText = document.getElementById("connText");
    const searchInput = document.getElementById("searchInput");
    const zoomLabel = document.getElementById("zoomLabel");
    const statsText = document.getElementById("statsText");
    const tooltip = document.getElementById("relationTooltip");
    const minimapCanvas = document.getElementById("minimapCanvas");
    const emptyState = document.getElementById("emptyState");
    const emptyMessage = document.getElementById("emptyMessage");

    const connModal = document.getElementById("connModal");
    const connForm = document.getElementById("connForm");
    const connError = document.getElementById("connError");
    const inputHost = document.getElementById("inputHost");
    const inputPort = document.getElementById("inputPort");
    const inputUser = document.getElementById("inputUser");
    const inputPassword = document.getElementById("inputPassword");

    const tableEls = new Map();
    const colEls = new Map();

    function snap(val) {
        if (!state.snapToGrid) return Math.round(val);
        return Math.round(val / state.gridSize) * state.gridSize;
    }

    function applyTransform() {
        canvas.style.transform = `translate(${state.pan.x}px, ${state.pan.y}px) scale(${state.zoom})`;
        zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
        viewport.style.backgroundPosition = `${state.pan.x}px ${state.pan.y}px`;
        viewport.style.backgroundSize = `${20 * state.zoom}px ${20 * state.zoom}px`;
        drawMinimap();
    }

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function keyIconSvg(col) {
        if (col.isPrimary) {
            const title = col.isForeignKey ? "Primary Key & Foreign Key" : "Primary Key";
            return `<span class="col-key pk" title="${title}">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2">
                    <circle cx="7.5" cy="15.5" r="4.5"></circle>
                    <path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"></path>
                </svg>
            </span>`;
        }
        if (col.isForeignKey) {
            return `<span class="col-key fk" title="Foreign Key">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2">
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
                </svg>
            </span>`;
        }
        if (col.isUnique) {
            return `<span class="col-key uni" title="Unique">
                <svg viewBox="0 0 24 24" width="10" height="10" fill="currentColor">
                    <polygon points="12 2 22 12 12 22 2 12"></polygon>
                </svg>
            </span>`;
        }
        if (col.isIndexed) {
            return `<span class="col-key idx" title="Indexed">
                <svg viewBox="0 0 24 24" width="9" height="9" fill="currentColor">
                    <circle cx="12" cy="12" r="5"></circle>
                </svg>
            </span>`;
        }
        return `<span class="col-key"></span>`;
    }

    function computeAutoLayout() {
        const tables = state.model.tables;
        const relations = state.model.relations;
        if (tables.length === 0) return;

        const parentsOf = new Map(tables.map((t) => [t.name, new Set()]));
        const childrenOf = new Map(tables.map((t) => [t.name, new Set()]));

        for (const rel of relations) {
            if (rel.fromTable !== rel.toTable && parentsOf.has(rel.fromTable) && childrenOf.has(rel.toTable)) {
                parentsOf.get(rel.fromTable).add(rel.toTable);
                childrenOf.get(rel.toTable).add(rel.fromTable);
            }
        }

        const depth = new Map();
        const visiting = new Set();

        function getDepth(name) {
            if (depth.has(name)) return depth.get(name);
            if (visiting.has(name)) return 0;
            visiting.add(name);
            let maxParent = -1;
            for (const p of parentsOf.get(name) || []) {
                maxParent = Math.max(maxParent, getDepth(p));
            }
            visiting.delete(name);
            const d = maxParent + 1;
            depth.set(name, d);
            return d;
        }

        for (const t of tables) {
            getDepth(t.name);
        }

        const layers = new Map();
        for (const t of tables) {
            const d = depth.get(t.name) || 0;
            if (!layers.has(d)) layers.set(d, []);
            layers.get(d).push(t);
        }

        const sortedDepths = Array.from(layers.keys()).sort((a, b) => a - b);
        const colGap = 360;
        const rowGap = 44;
        const startX = 60;
        const startY = 40;

        for (const d of sortedDepths) {
            const group = layers.get(d);
            group.sort((a, b) => {
                const ca = (parentsOf.get(a.name)?.size || 0) + (childrenOf.get(a.name)?.size || 0);
                const cb = (parentsOf.get(b.name)?.size || 0) + (childrenOf.get(b.name)?.size || 0);
                return cb - ca || a.name.localeCompare(b.name);
            });

            let y = startY;
            for (const t of group) {
                const cardHeight = 44 + t.columns.length * 26 + 12;
                const prev = state.positions[t.name];
                state.positions[t.name] = {
                    x: snap(startX + d * colGap),
                    y: snap(y),
                    collapsed: prev?.collapsed || false,
                };
                y += cardHeight + rowGap;
            }
        }
    }

    function renderTables() {
        tablesLayer.innerHTML = "";
        tableEls.clear();
        colEls.clear();

        state.model.tables.forEach((table, idx) => {
            const pos = state.positions[table.name] || {
                x: 60 + (idx % 4) * 320,
                y: 40 + Math.floor(idx / 4) * 260,
                collapsed: false,
            };
            state.positions[table.name] = pos;

            const card = document.createElement("div");
            card.className = "table-card" + (pos.collapsed ? " collapsed" : "");
            if (state.focusedTable && state.focusedTable === table.name) {
                card.classList.add("focused");
            }
            card.style.left = `${pos.x}px`;
            card.style.top = `${pos.y}px`;
            card.style.setProperty("--table-accent", TABLE_ACCENTS[idx % TABLE_ACCENTS.length]);
            card.dataset.table = table.name;

            const header = document.createElement("div");
            header.className = "table-header";
            header.innerHTML = `
                <div class="table-title-wrap">
                    <svg class="table-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <rect x="3" y="4" width="18" height="16" rx="2"></rect>
                        <path d="M3 10h18M9 10v10"></path>
                    </svg>
                    <span class="table-name" title="${escapeHtml(table.name)}">${escapeHtml(table.name)}</span>
                </div>
                <div class="table-meta">
                    <span class="table-badge" title="${table.columns.length} columns">${table.columns.length}</span>
                    <button class="table-collapse" title="Collapse / Expand">
                        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="${pos.collapsed ? "m6 9 6 6 6-6" : "m18 15-6-6-6 6"}"></path>
                        </svg>
                    </button>
                </div>
            `;

            const colList = document.createElement("div");
            colList.className = "table-columns";

            for (const col of table.columns) {
                const row = document.createElement("div");
                row.className = "col-row";
                row.dataset.table = table.name;
                row.dataset.column = col.name;

                const nameCls = ["col-name", col.isPrimary ? "is-pk" : "", col.isForeignKey ? "is-fk" : ""]
                    .filter(Boolean)
                    .join(" ");
                row.innerHTML = `
                    <div class="col-left">
                        ${keyIconSvg(col)}
                        <span class="${nameCls}" title="${escapeHtml(col.name)}">${escapeHtml(col.name)}</span>
                    </div>
                    <span class="col-type">${escapeHtml(col.columnType)}${col.nullable ? '<span class="col-null">?</span>' : ""}</span>
                `;

                row.addEventListener("mouseenter", () => highlightColumnRelations(table.name, col.name, true));
                row.addEventListener("mouseleave", () => highlightColumnRelations(table.name, col.name, false));

                colList.appendChild(row);
                colEls.set(`${table.name}.${col.name}`, row);
            }

            header.querySelector(".table-collapse").addEventListener("click", (e) => {
                e.stopPropagation();
                pos.collapsed = !pos.collapsed;
                card.classList.toggle("collapsed", pos.collapsed);
                header.querySelector(".table-collapse svg path").setAttribute(
                    "d",
                    pos.collapsed ? "m6 9 6 6 6-6" : "m18 15-6-6-6 6"
                );
                renderRelations();
                drawMinimap();
            });

            header.addEventListener("mousedown", (e) => {
                if (e.button !== 0 || e.target.closest(".table-collapse")) return;
                e.stopPropagation();
                card.classList.add("dragging");

                const startMouseX = e.clientX;
                const startMouseY = e.clientY;
                const startX = pos.x;
                const startY = pos.y;

                const onMove = (ev) => {
                    const dx = (ev.clientX - startMouseX) / state.zoom;
                    const dy = (ev.clientY - startMouseY) / state.zoom;
                    pos.x = snap(startX + dx);
                    pos.y = snap(startY + dy);
                    card.style.left = `${pos.x}px`;
                    card.style.top = `${pos.y}px`;
                    renderRelations();
                    drawMinimap();
                };

                const onUp = () => {
                    card.classList.remove("dragging");
                    window.removeEventListener("mousemove", onMove);
                    window.removeEventListener("mouseup", onUp);
                };

                window.addEventListener("mousemove", onMove);
                window.addEventListener("mouseup", onUp);
            });

            card.appendChild(header);
            card.appendChild(colList);
            tablesLayer.appendChild(card);
            tableEls.set(table.name, card);
        });

        applySearchFilter();
    }

    function getAnchorPoint(tableName, colName, side) {
        const card = tableEls.get(tableName);
        const pos = state.positions[tableName];
        if (!card || !pos) return null;

        const w = card.offsetWidth || 250;
        const colEl = colEls.get(`${tableName}.${colName}`);
        let yOffset = 20;

        if (colEl && !pos.collapsed) {
            yOffset = colEl.offsetTop + colEl.offsetHeight / 2;
        }

        return {
            x: side === "left" ? pos.x : pos.x + w,
            y: pos.y + yOffset,
        };
    }

    function renderRelations() {
        relationsLayer.innerHTML = "";

        state.model.relations.forEach((rel, idx) => {
            const fromCard = tableEls.get(rel.fromTable);
            const toCard = tableEls.get(rel.toTable);
            if (!fromCard || !toCard) return;

            const fromPos = state.positions[rel.fromTable];
            const toPos = state.positions[rel.toTable];
            const fromW = fromCard.offsetWidth || 250;
            const toW = toCard.offsetWidth || 250;

            let fromSide = "right";
            let toSide = "left";
            if (rel.fromTable === rel.toTable) {
                fromSide = "right";
                toSide = "right";
            } else if (fromPos.x + fromW / 2 > toPos.x + toW / 2) {
                fromSide = "left";
                toSide = "right";
            }

            const p1 = getAnchorPoint(rel.fromTable, rel.fromColumn, fromSide);
            const p2 = getAnchorPoint(rel.toTable, rel.toColumn, toSide);
            if (!p1 || !p2) return;

            const color = RELATION_COLORS[idx % RELATION_COLORS.length];
            const dx = Math.abs(p2.x - p1.x);
            const curve = rel.fromTable === rel.toTable ? 65 : Math.max(48, Math.min(180, dx * 0.48));
            const c1x = fromSide === "right" ? p1.x + curve : p1.x - curve;
            const c2x = toSide === "right" ? p2.x + curve : p2.x - curve;

            const d = `M ${p1.x} ${p1.y} C ${c1x} ${p1.y}, ${c2x} ${p2.y}, ${p2.x} ${p2.y}`;

            const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
            g.dataset.relId = rel.id;
            g.dataset.from = `${rel.fromTable}.${rel.fromColumn}`;
            g.dataset.to = `${rel.toTable}.${rel.toColumn}`;

            const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
            line.setAttribute("d", d);
            line.setAttribute("fill", "none");
            line.setAttribute("stroke", color);
            line.setAttribute("stroke-width", "1.9");
            line.setAttribute("stroke-opacity", "0.85");
            line.classList.add("rel-line");

            const hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
            hit.setAttribute("d", d);
            hit.setAttribute("fill", "none");
            hit.setAttribute("stroke", "transparent");
            hit.setAttribute("stroke-width", "12");
            hit.classList.add("rel-hit");

            const fkDot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
            fkDot.setAttribute("cx", p1.x);
            fkDot.setAttribute("cy", p1.y);
            fkDot.setAttribute("r", "3.5");
            fkDot.setAttribute("fill", color);

            const pkRing = document.createElementNS("http://www.w3.org/2000/svg", "circle");
            pkRing.setAttribute("cx", p2.x);
            pkRing.setAttribute("cy", p2.y);
            pkRing.setAttribute("r", "4");
            pkRing.setAttribute("fill", "var(--bg)");
            pkRing.setAttribute("stroke", color);
            pkRing.setAttribute("stroke-width", "2");

            hit.addEventListener("mouseenter", (ev) => {
                relationsLayer.classList.add("dimmed");
                line.classList.add("highlighted");
                colEls.get(`${rel.fromTable}.${rel.fromColumn}`)?.classList.add("highlighted");
                colEls.get(`${rel.toTable}.${rel.toColumn}`)?.classList.add("highlighted");
                tooltip.textContent = `${rel.fromTable}.${rel.fromColumn} → ${rel.toTable}.${rel.toColumn}  [${rel.deleteRule}]`;
                tooltip.style.left = `${ev.clientX + 12}px`;
                tooltip.style.top = `${ev.clientY + 12}px`;
                tooltip.classList.remove("hidden");
            });

            hit.addEventListener("mousemove", (ev) => {
                tooltip.style.left = `${ev.clientX + 12}px`;
                tooltip.style.top = `${ev.clientY + 12}px`;
            });

            hit.addEventListener("mouseleave", () => {
                relationsLayer.classList.remove("dimmed");
                line.classList.remove("highlighted");
                colEls.get(`${rel.fromTable}.${rel.fromColumn}`)?.classList.remove("highlighted");
                colEls.get(`${rel.toTable}.${rel.toColumn}`)?.classList.remove("highlighted");
                tooltip.classList.add("hidden");
            });

            g.appendChild(line);
            g.appendChild(fkDot);
            g.appendChild(pkRing);
            g.appendChild(hit);
            relationsLayer.appendChild(g);
        });
    }

    function highlightColumnRelations(tableName, colName, active) {
        const key = `${tableName}.${colName}`;
        const groups = relationsLayer.querySelectorAll("g");
        let matched = false;

        groups.forEach((g) => {
            if (g.dataset.from === key || g.dataset.to === key) {
                matched = true;
                const line = g.querySelector(".rel-line");
                if (active) {
                    line?.classList.add("highlighted");
                    colEls.get(g.dataset.from)?.classList.add("highlighted");
                    colEls.get(g.dataset.to)?.classList.add("highlighted");
                } else {
                    line?.classList.remove("highlighted");
                    colEls.get(g.dataset.from)?.classList.remove("highlighted");
                    colEls.get(g.dataset.to)?.classList.remove("highlighted");
                }
            }
        });

        relationsLayer.classList.toggle("dimmed", active && matched);
    }

    function applySearchFilter() {
        const q = state.searchQuery.trim().toLowerCase();
        for (const table of state.model.tables) {
            const card = tableEls.get(table.name);
            if (!card) continue;
            if (!q) {
                card.classList.remove("dimmed");
                continue;
            }
            const nameMatch = table.name.toLowerCase().includes(q);
            const colMatch = table.columns.some((c) => c.name.toLowerCase().includes(q));
            card.classList.toggle("dimmed", !(nameMatch || colMatch));
        }
    }

    function fitToView() {
        if (state.model.tables.length === 0) return;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

        for (const t of state.model.tables) {
            const pos = state.positions[t.name];
            const el = tableEls.get(t.name);
            if (!pos || !el) continue;
            minX = Math.min(minX, pos.x);
            minY = Math.min(minY, pos.y);
            maxX = Math.max(maxX, pos.x + el.offsetWidth);
            maxY = Math.max(maxY, pos.y + el.offsetHeight);
        }

        if (!Number.isFinite(minX)) return;
        const pad = 80;
        const vw = viewport.clientWidth - pad * 2;
        const vh = viewport.clientHeight - pad * 2 - 40;
        const bw = Math.max(100, maxX - minX);
        const bh = Math.max(100, maxY - minY);

        state.zoom = Math.max(0.25, Math.min(1.15, Math.min(vw / bw, vh / bh)));
        state.pan.x = (viewport.clientWidth - bw * state.zoom) / 2 - minX * state.zoom;
        state.pan.y = (viewport.clientHeight - bh * state.zoom) / 2 - minY * state.zoom + 24;
        applyTransform();
    }

    function drawMinimap() {
        const ctx = minimapCanvas.getContext("2d");
        const mw = minimapCanvas.width;
        const mh = minimapCanvas.height;
        ctx.clearRect(0, 0, mw, mh);

        if (state.model.tables.length === 0) return;

        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const t of state.model.tables) {
            const pos = state.positions[t.name];
            const el = tableEls.get(t.name);
            if (!pos || !el) continue;
            minX = Math.min(minX, pos.x);
            minY = Math.min(minY, pos.y);
            maxX = Math.max(maxX, pos.x + el.offsetWidth);
            maxY = Math.max(maxY, pos.y + el.offsetHeight);
        }
        if (!Number.isFinite(minX)) return;

        const pad = 40;
        minX -= pad; minY -= pad; maxX += pad; maxY += pad;
        const scale = Math.min(mw / Math.max(1, maxX - minX), mh / Math.max(1, maxY - minY));

        ctx.fillStyle = "rgba(56, 189, 248, 0.35)";
        ctx.strokeStyle = "rgba(56, 189, 248, 0.7)";
        ctx.lineWidth = 1;

        for (const t of state.model.tables) {
            const pos = state.positions[t.name];
            const el = tableEls.get(t.name);
            if (!pos || !el) continue;
            const x = (pos.x - minX) * scale;
            const y = (pos.y - minY) * scale;
            const w = el.offsetWidth * scale;
            const h = el.offsetHeight * scale;
            ctx.fillRect(x, y, w, h);
            ctx.strokeRect(x, y, w, h);
        }

        const vx = (-state.pan.x / state.zoom - minX) * scale;
        const vy = (-state.pan.y / state.zoom - minY) * scale;
        const vw = (viewport.clientWidth / state.zoom) * scale;
        const vh = (viewport.clientHeight / state.zoom) * scale;
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 1.2;
        ctx.strokeRect(vx, vy, vw, vh);
    }

    async function loadSchemaData(schemaName) {
        if (!schemaName) return;
        state.currentSchema = schemaName;
        document.title = `MySQL Visualizer — ${schemaName}`;
        statsText.textContent = `Loading ${schemaName}...`;

        try {
            const data = await window.mwbVisualApi.introspectSchema(state.config, schemaName);
            state.model = data;
            state.positions = {};
            computeAutoLayout();

            emptyState.classList.add("hidden");
            renderTables();
            renderRelations();
            fitToView();

            statsText.textContent = `${schemaName} · ${data.tables.length} tables · ${data.relations.length} relations`;
        } catch (err) {
            statsText.textContent = "Error loading schema";
            showConnectionError(err?.message || String(err));
        }
    }

    async function initWithSchema(preferredSchema) {
        connText.textContent = `${state.config.host}:${state.config.port}`;
        connBadge.querySelector(".status-dot").classList.remove("error");

        try {
            const schemas = await window.mwbVisualApi.listSchemas(state.config);
            if (schemas.length === 0) {
                emptyState.classList.remove("hidden");
                emptyMessage.textContent = "No user databases found on this MySQL server.";
                return;
            }
            const target = schemas.includes(preferredSchema) ? preferredSchema : schemas[0];
            await loadSchemaData(target);
        } catch (err) {
            showConnectionError(err?.message || String(err));
        }
    }

    function showConnectionError(msg) {
        connBadge.querySelector(".status-dot").classList.add("error");
        emptyState.classList.remove("hidden");
        emptyMessage.textContent = `Could not connect to ${state.config.host}:${state.config.port} (${msg})`;
        connError.textContent = msg;
        connError.classList.remove("hidden");
    }

    // Canvas pan & zoom
    viewport.addEventListener("mousedown", (e) => {
        if (e.button !== 0 && e.button !== 1) return;
        if (e.target.closest(".table-card")) return;

        viewport.classList.add("panning");
        const startX = e.clientX - state.pan.x;
        const startY = e.clientY - state.pan.y;

        const onMove = (ev) => {
            state.pan.x = ev.clientX - startX;
            state.pan.y = ev.clientY - startY;
            applyTransform();
        };

        const onUp = () => {
            viewport.classList.remove("panning");
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
        };

        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
    });

    viewport.addEventListener("wheel", (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.09 : 0.91;
        const nextZoom = Math.max(0.2, Math.min(2.2, state.zoom * factor));
        const rect = viewport.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;

        state.pan.x = mx - ((mx - state.pan.x) / state.zoom) * nextZoom;
        state.pan.y = my - ((my - state.pan.y) / state.zoom) * nextZoom;
        state.zoom = nextZoom;
        applyTransform();
    }, { passive: false });

    // Toolbar controls
    searchInput.addEventListener("input", () => {
        state.searchQuery = searchInput.value;
        applySearchFilter();
    });

    document.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
            e.preventDefault();
            searchInput.focus();
            searchInput.select();
        }
    });

    document.getElementById("btnAutoLayout").addEventListener("click", () => {
        computeAutoLayout();
        renderTables();
        renderRelations();
        fitToView();
    });

    document.getElementById("btnFitView").addEventListener("click", fitToView);

    document.getElementById("btnZoomIn").addEventListener("click", () => {
        state.zoom = Math.min(2.2, state.zoom * 1.15);
        applyTransform();
    });

    document.getElementById("btnZoomOut").addEventListener("click", () => {
        state.zoom = Math.max(0.2, state.zoom / 1.15);
        applyTransform();
    });

    document.getElementById("btnSnap").addEventListener("click", (e) => {
        state.snapToGrid = !state.snapToGrid;
        e.currentTarget.classList.toggle("active", state.snapToGrid);
    });

    document.getElementById("btnTheme").addEventListener("click", () => {
        const html = document.documentElement;
        html.dataset.theme = html.dataset.theme === "dark" ? "light" : "dark";
        drawMinimap();
    });

    document.getElementById("btnRefresh").addEventListener("click", () => {
        loadSchemaData(state.currentSchema);
    });

    document.getElementById("btnExport").addEventListener("click", async () => {
        if (!state.model.tables.length) return;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const t of state.model.tables) {
            const p = state.positions[t.name];
            const el = tableEls.get(t.name);
            if (!p || !el) continue;
            minX = Math.min(minX, p.x);
            minY = Math.min(minY, p.y);
            maxX = Math.max(maxX, p.x + el.offsetWidth);
            maxY = Math.max(maxY, p.y + el.offsetHeight);
        }
        const pad = 40;
        const w = Math.ceil(maxX - minX + pad * 2);
        const h = Math.ceil(maxY - minY + pad * 2);
        const ox = -minX + pad;
        const oy = -minY + pad;

        const isLight = document.documentElement.dataset.theme === "light";
        const bgHex = isLight ? "#f4f6fa" : "#0b0f17";
        const cardFill = isLight ? "#ffffff" : "#121826";
        const headerFill = isLight ? "#f8fafc" : "#171f30";
        const strokeHex = isLight ? "#cbd5e1" : "#2a3449";
        const titleHex = isLight ? "#0f172a" : "#e2e8f0";
        const colHex = isLight ? "#334155" : "#cbd5e1";

        let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="background:${bgHex};font-family:Segoe UI,sans-serif;">\n`;
        svg += `<g transform="translate(${ox},${oy})">\n`;
        svg += relationsLayer.innerHTML.replace(/var\(--bg\)/g, bgHex) + "\n";

        for (const t of state.model.tables) {
            const p = state.positions[t.name];
            const el = tableEls.get(t.name);
            if (!p || !el) continue;
            const cw = el.offsetWidth;
            const ch = el.offsetHeight;
            svg += `<rect x="${p.x}" y="${p.y}" width="${cw}" height="${ch}" rx="8" fill="${cardFill}" stroke="${strokeHex}"/>\n`;
            svg += `<rect x="${p.x}" y="${p.y}" width="${cw}" height="34" rx="8" fill="${headerFill}"/>\n`;
            svg += `<text x="${p.x + 12}" y="${p.y + 22}" fill="${titleHex}" font-size="13" font-weight="600">${escapeHtml(t.name)}</text>\n`;
            if (!p.collapsed) {
                t.columns.forEach((col, i) => {
                    const cy = p.y + 54 + i * 26;
                    svg += `<text x="${p.x + 12}" y="${cy}" fill="${col.isPrimary ? "#f59e0b" : col.isForeignKey ? "#38bdf8" : colHex}" font-size="12">${escapeHtml(col.name)}</text>\n`;
                    svg += `<text x="${p.x + cw - 12}" y="${cy}" text-anchor="end" fill="#64748b" font-size="11" font-family="Consolas,monospace">${escapeHtml(col.columnType)}</text>\n`;
                });
            }
        }
        svg += `</g></svg>`;

        await window.mwbVisualApi.exportSvg({
            defaultName: `${state.currentSchema || "schema"}-diagram.svg`,
            content: svg,
            filters: [{ name: "SVG Vector", extensions: ["svg"] }],
        });
    });

    // Connection modal
    function openConnModal() {
        inputHost.value = state.config.host;
        inputPort.value = state.config.port;
        inputUser.value = state.config.user;
        inputPassword.value = state.config.password || "";
        connError.classList.add("hidden");
        connModal.classList.remove("hidden");
    }

    connBadge.addEventListener("click", openConnModal);
    document.getElementById("btnOpenConnModal").addEventListener("click", openConnModal);
    document.getElementById("btnCloseConnModal").addEventListener("click", () => connModal.classList.add("hidden"));
    document.getElementById("btnCancelConn").addEventListener("click", () => connModal.classList.add("hidden"));

    connForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        state.config = {
            host: inputHost.value.trim(),
            port: Number(inputPort.value) || 44444,
            user: inputUser.value.trim(),
            password: inputPassword.value,
        };
        connModal.classList.add("hidden");
        await initWithSchema(state.currentSchema);
    });

    // Boot
    (async () => {
        const ctx = await window.mwbVisualApi.getInitialContext();
        if (ctx?.connection) {
            state.config = {
                host: ctx.connection.host || "127.0.0.1",
                port: Number(ctx.connection.port) || 44444,
                user: ctx.connection.user || "root",
                password: "",
            };
        }
        state.focusedTable = ctx?.table || "";
        await initWithSchema(ctx?.schema || "");
    })();
})();
