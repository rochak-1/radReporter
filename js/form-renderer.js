// form-renderer.js — Dynamic Form Renderer
//
// Reads schemas/template.json + modules/index.json (both fetched by app.js)
// and builds the findings UI entirely from JSON — no hardcoding needed.
//
// To add a new finding module:
//   1. Create modules/<id>.json  (set "parentSection" to match a section id)
//   2. Add "<id>" to modules/index.json
//   Done — the UI updates automatically on next page load.

const FormRenderer = (() => {

  const findings = {};
  const DEBUG    = true;

  // Global bindings for the search modal
  setTimeout(() => {
    // Search modal
    const btnCloseSearch = document.getElementById('btn-close-module-search');
    if (btnCloseSearch) btnCloseSearch.addEventListener('click', () => {
      document.getElementById('module-search-modal').style.display = 'none';
    });

    // Info modal
    const infoModal = document.getElementById('field-info-modal');
    const btnCloseInfo = document.getElementById('btn-close-info-modal');
    const btnCloseInfoOk = document.getElementById('btn-close-info-modal-ok');
    
    const closeInfo = () => { if (infoModal) infoModal.style.display = 'none'; };
    if (btnCloseInfo) btnCloseInfo.addEventListener('click', closeInfo);
    if (btnCloseInfoOk) btnCloseInfoOk.addEventListener('click', closeInfo);
    
    if (infoModal) {
      infoModal.addEventListener('click', (e) => {
        if (e.target === infoModal) closeInfo();
      });
    }
  }, 0);

  function showFieldInfo(title, schema) {
    const modal = document.getElementById('field-info-modal');
    if (!modal) return;

    document.getElementById('info-modal-title').textContent = title;
    document.getElementById('info-modal-desc').textContent = schema.description || 'No description available.';
    
    const sig = schema['x-clinicalSignificance'];
    const sigGroup = document.getElementById('info-modal-significance-group');
    if (sig) {
      sigGroup.style.display = 'block';
      document.getElementById('info-modal-significance').textContent = sig;
    } else {
      sigGroup.style.display = 'none';
    }

    const notes = schema['x-notes'];
    const notesGroup = document.getElementById('info-modal-notes-group');
    if (notes) {
      notesGroup.style.display = 'block';
      document.getElementById('info-modal-notes').textContent = notes;
    } else {
      notesGroup.style.display = 'none';
    }

    modal.style.display = 'flex';
  }

  // ─────────────────────────────────────────────────────────
  // Entry point — called by app.js with template + moduleIndex
  // ─────────────────────────────────────────────────────────
  async function buildFromTemplate(template, moduleIndex = []) {
    const container = document.getElementById('findings-body');
    if (!container) { console.error('❌ Missing #findings-body'); return; }

    if (DEBUG) console.log('📦 Template:', template);
    if (DEBUG) console.log('📦 Module index:', moduleIndex);

    container.innerHTML = '<div class="loading-state">Loading sections…</div>';

    // ── 1. Load all section schemas ──────────────────────────
    const sectionResults = await Promise.allSettled(
      (template.sections || [])
        .filter(s => s.enabled)
        .map(async s => {
          const schema = await loadJSON(s.file);
          return { config: s, schema };
        })
    );

    // ── 2. Load ALL module schemas listed in modules/index.json ─
    //    Each module declares its own "parentSection" so we know
    //    which section to attach it to — no template wiring needed.
    const moduleSchemas = {}; // id → schema
    await Promise.allSettled(
      moduleIndex.map(async id => {
        try {
          const schema = await loadJSON(`modules/${id}.json`);
          moduleSchemas[id] = schema;
          if (DEBUG) console.log(`✅ Module loaded: ${id} → section: ${schema.parentSection}`);
        } catch (err) {
          console.warn(`⚠️ Could not load module "${id}":`, err.message);
        }
      })
    );

    // ── 3. Build a map: sectionId → [moduleId, …] ───────────
    const sectionModuleMap = {}; // sectionId → [moduleId, …]
    for (const [id, schema] of Object.entries(moduleSchemas)) {
      const parent = schema.parentSection;
      if (!parent) { console.warn(`⚠️ Module "${id}" has no parentSection`); continue; }
      if (!sectionModuleMap[parent]) sectionModuleMap[parent] = [];
      sectionModuleMap[parent].push(id);
    }
    if (DEBUG) console.log('🗂️ Section→modules map:', sectionModuleMap);

    // ── 4. Render sections & Expose Schemas globally ─────────
    container.innerHTML = '';
    window.FieldSchemas = {};
    window.ModuleParents = {};
    window.ModuleSchemas = moduleSchemas; // Expose full schemas
    window.SectionSchemas = {}; // NEW: Expose full section schemas

    for (const [id, schema] of Object.entries(moduleSchemas)) {
      if (schema.parentSection) window.ModuleParents[id] = schema.parentSection;
      if (schema.properties) Object.assign(window.FieldSchemas, schema.properties);
    }

    for (const result of sectionResults) {
      if (result.status === 'fulfilled') {
        const { config, schema } = result.value;
        window.SectionSchemas[config.id] = schema; // NEW
        if (schema.properties) Object.assign(window.FieldSchemas, schema.properties);
        
        const modulesForSection  = sectionModuleMap[config.id] || [];

        const block = buildSectionBlock(config, schema, modulesForSection, moduleSchemas);
        container.appendChild(block);
        findings[config.id] = getDefaults(schema);
      } else {
        console.error('❌ Section failed:', result.reason);
        container.appendChild(buildErrorBlock('Failed to load section'));
      }
    }

    ReportGenerator?.render?.(findings);
  }

  // ─────────────────────────────────────────────────────────
  // Section block
  // ─────────────────────────────────────────────────────────
  function buildSectionBlock(config, schema, moduleIds, moduleSchemas) {
    if (!schema?.properties) return buildErrorBlock('Schema missing properties');

    const block = document.createElement('div');
    block.className = 'section-block';
    block.dataset.sectionId = config.id;

    // Collapsible header
    const toggle = document.createElement('button');
    toggle.className = 'section-toggle';
    toggle.innerHTML = `
      <span>${schema.title || config.label || config.id}</span>
      <svg class="section-chevron" width="14" height="14" viewBox="0 0 24 24"
           fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="6 9 12 15 18 9"/>
      </svg>`;
    toggle.addEventListener('click', () => block.classList.toggle('collapsed'));

    const content = document.createElement('div');
    content.className = 'section-content';

    // Section fields - Split into Required and Optional
    const requiredFields = document.createElement('div');
    requiredFields.className = 'required-fields-container';
    
    const optionalFields = document.createElement('div');
    optionalFields.className = 'optional-fields-container';
    optionalFields.style.display = 'none';

    let optionalCount = 0;
    for (const [fieldId, fieldSchema] of Object.entries(schema.properties || {})) {
      const isRequired = (schema.required || []).includes(fieldId);
      const fieldNode = buildField(config.id, fieldId, fieldSchema, isRequired);
      if (isRequired) {
        requiredFields.appendChild(fieldNode);
      } else {
        optionalFields.appendChild(fieldNode);
        optionalCount++;
      }
    }
    
    content.appendChild(requiredFields);
    
    if (optionalCount > 0) {
      const btnShowMore = document.createElement('button');
      btnShowMore.className = 'show-more-btn';
      btnShowMore.innerHTML = `<span>Show ${optionalCount} More Fields</span> <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>`;
      
      btnShowMore.addEventListener('click', () => {
        const isHidden = optionalFields.style.display === 'none';
        optionalFields.style.display = isHidden ? 'block' : 'none';
        btnShowMore.classList.toggle('active', isHidden);
        btnShowMore.querySelector('span').textContent = isHidden ? 'Show Fewer Fields' : `Show ${optionalCount} More Fields`;
      });
      
      content.appendChild(btnShowMore);
      content.appendChild(optionalFields);
    }

    // Module logic: build on demand via Search modal
    let instanceCount = 0;

    if (moduleIds.length > 0) {
      const btnAddModule = document.createElement('button');
      btnAddModule.className = 'module-toggle-btn';
      btnAddModule.style.borderStyle = 'dashed';
      btnAddModule.style.marginTop = '16px';
      btnAddModule.innerHTML = `<span>+ Add Finding Module</span>`;
      
      btnAddModule.addEventListener('click', () => {
        openModuleSearch(moduleIds, moduleSchemas, config.id, content, btnAddModule, () => ++instanceCount);
      });
      content.appendChild(btnAddModule);
    }

    block.appendChild(toggle);
    block.appendChild(content);
    return block;
  }

  // ─────────────────────────────────────────────────────────
  // Field builder — renders the appropriate input for each type
  // ─────────────────────────────────────────────────────────
  function buildField(sectionId, fieldId, fieldSchema, isRequired) {
    const group = document.createElement('div');
    group.className = 'field-group';

    const label = document.createElement('div');
    label.className = 'field-label';
    label.innerHTML = `
      ${isRequired ? '<span class="required-dot" title="Required"></span>' : ''}
      <span>${fieldSchema.title || fieldId}</span>
      ${fieldSchema.description
        ? `<button class="info-btn" title="View details">?</button>`
        : ''}`;

    if (fieldSchema.description) {
      label.querySelector('.info-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        showFieldInfo(fieldSchema.title || fieldId, fieldSchema);
      });
    }

    let input;
    let isMultiSelect = false;

    if (fieldSchema.enum) {
      input = document.createElement('select');
      input.className = 'field-input';
      for (const option of fieldSchema.enum) {
        const opt = document.createElement('option');
        opt.value = option;
        opt.textContent = option;
        input.appendChild(opt);
      }
      if (fieldSchema.default !== undefined) input.value = fieldSchema.default;

    } else if (fieldSchema.type === 'array' && fieldSchema.items && fieldSchema.items.enum) {
      isMultiSelect = true;
      input = document.createElement('div');
      input.className = 'field-input multi-select-group';
      input.style.border = 'none';
      input.style.background = 'transparent';
      input.style.padding = '0';
      
      const defaultSet = new Set(fieldSchema.default || []);
      for (const option of fieldSchema.items.enum) {
        const lbl = document.createElement('label');
        lbl.style.display = 'flex';
        lbl.style.alignItems = 'center';
        lbl.style.gap = '6px';
        lbl.style.marginBottom = '4px';
        lbl.style.cursor = 'pointer';
        lbl.style.fontSize = '13px';
        
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = option;
        cb.className = 'field-input multi-select-checkbox';
        cb.checked = defaultSet.has(option);
        
        lbl.appendChild(cb);
        lbl.appendChild(document.createTextNode(option));
        input.appendChild(lbl);
      }

    } else if (fieldSchema.type === 'boolean') {
      input = document.createElement('select');
      input.className = 'field-input';
      
      const optBlank = document.createElement('option');
      optBlank.value = '';
      optBlank.textContent = '-- Select --';
      input.appendChild(optBlank);
      
      const optYes = document.createElement('option');
      optYes.value = 'true';
      optYes.textContent = 'Yes';
      input.appendChild(optYes);
      
      const optNo = document.createElement('option');
      optNo.value = 'false';
      optNo.textContent = 'No';
      input.appendChild(optNo);

      if (fieldSchema.default === true) input.value = 'true';
      else if (fieldSchema.default === false) input.value = 'false';
      else input.value = '';

    } else if (fieldSchema.type === 'number' || fieldSchema.type === 'integer') {
      input = document.createElement('input');
      input.type = 'number';
      input.className = 'field-input';
      input.value = fieldSchema.default ?? '';
      if (fieldSchema.minimum !== undefined) input.min = fieldSchema.minimum;
      if (fieldSchema.maximum !== undefined) input.max = fieldSchema.maximum;

    } else {
      input = document.createElement('input');
      input.type = 'text';
      input.className = 'field-input';
      input.placeholder = fieldSchema.placeholder || '';
      input.value = fieldSchema.default ?? '';
    }

    input.id = `field-${sectionId}-${fieldId}`;
    input.dataset.sectionId = sectionId;
    input.dataset.fieldId   = fieldId;

    input.addEventListener('change', () => {
      let val;
      if (isMultiSelect) {
        const checkboxes = input.querySelectorAll('input[type="checkbox"]');
        val = Array.from(checkboxes).filter(cb => cb.checked).map(cb => cb.value);
      } else if (fieldSchema.type === 'boolean') {
        val = input.value === 'true' ? true : (input.value === 'false' ? false : undefined);
      } else {
        val = input.value;
      }
      
      if (!findings[sectionId]) findings[sectionId] = {};
      findings[sectionId][fieldId] = val;
      
      const changed = JSON.stringify(val) !== JSON.stringify(fieldSchema.default ?? (isMultiSelect ? [] : ''));
      if (!isMultiSelect) {
        input.classList.toggle('changed', changed);
      }
      ReportGenerator?.render?.(findings);
    });

    group.appendChild(label);
    group.appendChild(input);
    return group;
  }

  // ─────────────────────────────────────────────────────────
  // Module section — a toggleable expandable block of fields
  // Schema is already loaded; no additional fetch needed here.
  // ─────────────────────────────────────────────────────────
  function buildModuleSection(parentSectionId, instanceId, schema) {
    const wrapper = document.createElement('div');
    wrapper.style.position = 'relative';

    const btn = document.createElement('button');
    btn.className = 'module-toggle-btn';

    const removeBtn = document.createElement('button');
    removeBtn.innerHTML = '×';
    removeBtn.style.position = 'absolute';
    removeBtn.style.right = '10px';
    removeBtn.style.top = '10px';
    removeBtn.style.background = 'transparent';
    removeBtn.style.border = 'none';
    removeBtn.style.color = 'var(--text-muted)';
    removeBtn.style.cursor = 'pointer';
    removeBtn.style.fontSize = '18px';
    removeBtn.title = 'Remove Module';
    
    // Explicitly deleting module instances
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      wrapper.remove();
      delete findings[instanceId];
      ReportGenerator?.render?.(findings);
    });

    const moduleBlock = document.createElement('div');
    moduleBlock.className = 'module-block';

    const titleStr = schema.title || instanceId.split('_')[0];
    updateModuleButton(btn, false, titleStr);

    btn.addEventListener('click', () => {
      const isActive = btn.classList.contains('active');

      if (isActive) {
        btn.classList.remove('active');
        updateModuleButton(btn, false, titleStr);
        moduleBlock.classList.remove('visible');
      } else {
        btn.classList.add('active');
        updateModuleButton(btn, true, titleStr);

        // Populate fields lazily on first open
        if (moduleBlock.innerHTML === '') {
          populateModuleBlock(moduleBlock, instanceId, schema);
          ReportGenerator?.render?.(findings);
        }
        moduleBlock.classList.add('visible');
      }
    });

    wrapper.appendChild(btn);
    wrapper.appendChild(removeBtn);
    wrapper.appendChild(moduleBlock);
    return wrapper;
  }

  // ─────────────────────────────────────────────────────────
  // Module Search Modal Logic
  // ─────────────────────────────────────────────────────────
  function openModuleSearch(availableIds, moduleSchemas, parentSectionId, contentNode, btnAddNode, getCount) {
    const modal = document.getElementById('module-search-modal');
    const input = document.getElementById('module-search-input');
    const results = document.getElementById('module-search-results');
    if (!modal) return;
    
    input.value = '';
    modal.style.display = 'flex';
    input.focus();

    function renderResults(filter) {
      results.innerHTML = '';
      
      const matched = availableIds.filter(id => {
        const title = moduleSchemas[id]?.title || id;
        return title.toLowerCase().includes(filter.toLowerCase()) || id.toLowerCase().includes(filter.toLowerCase());
      });

      if (matched.length === 0) {
        results.innerHTML = '<div style="color:var(--text-muted);font-size:12px;padding:8px;">No modules found.</div>';
        return;
      }

      matched.forEach(id => {
        const schema = moduleSchemas[id];
        const btn = document.createElement('button');
        btn.className = 'btn';
        btn.style.textAlign = 'left';
        btn.style.width = '100%';
        btn.style.padding = '10px 12px';
        btn.style.display = 'flex';
        btn.style.justifyContent = 'space-between';
        btn.style.alignItems = 'center';
        
        const title = schema.title || id;
        
        btn.innerHTML = `<span>${title}</span>`;
        btn.addEventListener('click', () => {
          const instanceId = `${id}_${getCount()}`;
          const wrapper = buildModuleSection(parentSectionId, instanceId, schema);
          wrapper.style.display = 'block';
          contentNode.insertBefore(wrapper, btnAddNode);
          
          // Auto expand it by clicking the toggle
          const toggleBtn = wrapper.querySelector('.module-toggle-btn');
          if (toggleBtn && !toggleBtn.classList.contains('active')) {
            toggleBtn.click();
          }
          modal.style.display = 'none';
        });
        results.appendChild(btn);
      });
    }

    renderResults('');
    input.oninput = (e) => renderResults(e.target.value);
  }

  // ─────────────────────────────────────────────────────────
  // Populate a module block with its fields
  // ─────────────────────────────────────────────────────────
  function populateModuleBlock(moduleBlock, moduleId, schema) {
    findings[moduleId] = getDefaults(schema);

    const titleContainer = document.createElement('div');
    titleContainer.className = 'module-title';
    titleContainer.style.display = 'flex';
    titleContainer.style.justifyContent = 'space-between';
    titleContainer.style.alignItems = 'center';

    const titleText = document.createElement('span');
    titleText.textContent = schema.title || moduleId;
    titleContainer.appendChild(titleText);

    // If the module has a main description or clinical significance (usually on 'presence' field)
    const mainField = schema.properties?.presence || schema.properties?.[Object.keys(schema.properties)[0]];
    if (mainField && (mainField.description || mainField['x-clinicalSignificance'])) {
      const infoBtn = document.createElement('button');
      infoBtn.className = 'info-btn';
      infoBtn.innerHTML = '?';
      infoBtn.title = 'Module Information';
      infoBtn.style.width = '14px';
      infoBtn.style.height = '14px';
      infoBtn.style.fontSize = '9px';
      
      infoBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        showFieldInfo(schema.title || moduleId, mainField);
      });
      titleContainer.appendChild(infoBtn);
    }
    
    moduleBlock.appendChild(titleContainer);

    // Split fields into Required and Optional
    const requiredFields = document.createElement('div');
    const optionalFields = document.createElement('div');
    optionalFields.style.display = 'none';
    
    let optionalCount = 0;
    for (const [fieldId, fieldSchema] of Object.entries(schema.properties || {})) {
      const isRequired = (schema.required || []).includes(fieldId);
      const fieldNode = buildField(moduleId, fieldId, fieldSchema, isRequired);
      if (isRequired) {
        requiredFields.appendChild(fieldNode);
      } else {
        optionalFields.appendChild(fieldNode);
        optionalCount++;
      }
    }

    moduleBlock.appendChild(requiredFields);

    if (optionalCount > 0) {
      const btnShowMore = document.createElement('button');
      btnShowMore.className = 'show-more-btn module-show-more';
      btnShowMore.innerHTML = `<span>Show ${optionalCount} More</span> <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>`;
      
      btnShowMore.addEventListener('click', () => {
        const isHidden = optionalFields.style.display === 'none';
        optionalFields.style.display = isHidden ? 'block' : 'none';
        btnShowMore.classList.toggle('active', isHidden);
        btnShowMore.querySelector('span').textContent = isHidden ? 'Show Less' : `Show ${optionalCount} More`;
      });
      
      moduleBlock.appendChild(btnShowMore);
      moduleBlock.appendChild(optionalFields);
    }
  }

  // ─────────────────────────────────────────────────────────
  // Helpers
  // ─────────────────────────────────────────────────────────
  function getDefaults(schema) {
    const defaults = {};
    for (const [key, prop] of Object.entries(schema.properties || {})) {
      if (prop.default !== undefined) defaults[key] = prop.default;
    }
    return defaults;
  }

  async function loadJSON(path) {
    if (DEBUG) console.log('📥 Fetching:', path);
    const res = await fetch(path + '?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status} — ${path}`);
    return res.json();
  }

  function buildErrorBlock(message) {
    const div = document.createElement('div');
    div.className = 'section-error';
    div.textContent = '⚠️ ' + message;
    return div;
  }

  function updateModuleButton(btn, active, label) {
    btn.innerHTML = `
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none"
           stroke="currentColor" stroke-width="2.5">
        ${active
          ? '<line x1="5" y1="12" x2="19" y2="12"/>'
          : '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>'
        }
      </svg>
      ${label}`;
  }

  return { buildFromTemplate, loadJSON };

})();