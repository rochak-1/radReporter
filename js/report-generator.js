// report-generator.js — Report Text Generator
//
// Converts the findings object → structured radiology report text.
// 
// For known sections/modules, rich sentence templates are used.
// For any NEW module added via JSON, a clean generic fallback is used
// automatically — no code changes needed.

const ReportGenerator = (() => {

  // ── Rich sentence templates for well-known fields ─────────
  // Add new entries here if you want custom sentences for new modules.
  // If a module/field is NOT listed here, a smart generic sentence is generated.
  const templates = {
    lungs: {
      assessability: {
        'Assessable': 'The lung parenchyma is assessable.',
        'Limited (technical factors)': 'Assessment of the lung parenchyma is limited by technical factors.',
        'Limited (pathology)': 'Assessment of the lung parenchyma is limited by underlying pathology.'
      },
      lungVolumes: {
        'Normal': 'Lung volumes are normal.',
        'Reduced bilateral': 'Bilateral reduction in lung volumes is noted.',
        'Reduced unilateral': 'Unilateral reduction in lung volume is present.'
      },
      lungLucency: {
        'Normal': 'Lung lucency is normal bilaterally.',
        'Increased bilateral': 'There is bilateral increase in lung lucency.',
        'Increased unilateral': 'Unilateral increase in lung lucency is observed.'
      }
    },

    heart: {
      cardiothoracicRatio: {
        'Normal (<0.5)': 'The cardiothoracic ratio is within normal limits.',
        'Mildly enlarged (0.5-0.55)': 'There is mild cardiomegaly.',
        'Moderately enlarged (0.55-0.6)': 'Moderate cardiomegaly is present.',
        'Severely enlarged (>0.6)': 'There is marked cardiomegaly.'
      },
      cardiacSilhouette: {
        'Normal': 'The cardiac silhouette is normal in contour.',
        'Abnormal contour': 'The cardiac silhouette demonstrates an abnormal contour.',
        'Obscured': 'The cardiac borders are partially obscured.'
      },
      mediastinum: {
        'Normal': 'The mediastinum is normal in width and contour.',
        'Widened': 'The mediastinum appears widened.',
        'Shifted left': 'There is leftward mediastinal shift.',
        'Shifted right': 'There is rightward mediastinal shift.'
      }
    },

    bones: {
      spine: {
        'Normal': 'The visible thoracic spine is normal.',
        'Scoliosis': 'Scoliotic curvature of the spine is noted.',
        'Kyphosis': 'Kyphotic deformity of the thoracic spine is present.',
        'Degenerative changes': 'Degenerative changes are noted in the thoracic spine.',
        'Compression fracture': 'A vertebral compression fracture is identified.'
      },
      ribs: {
        'Intact': 'The ribs are intact bilaterally.',
        'Fracture seen': 'Rib fracture(s) are identified.',
        'Old healed fracture': 'Evidence of old healed rib fracture(s) is present.'
      },
      softTissues: {
        'Normal': 'The soft tissues are unremarkable.',
        'Surgical emphysema': 'Surgical emphysema is present in the soft tissues.',
        'Calcification': 'Soft tissue calcification is noted.',
        'Mass / swelling': 'A soft tissue mass or swelling is identified.'
      }
    },

    // ── Module: Consolidation (rich multi-field sentence) ────
    consolidation: {
      _composite: true  // signals this module uses a custom builder below
    }
  };

  // ── Known "normal" values — used to colour-code report lines ─
  const NORMAL_VALUES = new Set([
    'Normal', 'Intact', 'Absent', 'Assessable', 'None',
    'Normal (<0.5)', 'Normal (assessable)'
  ]);


  // ── Render findings → report HTML ────────────────────────
  function render(findings) {
    const output = document.getElementById('report-output');
    if (!output) return;

    // 1. Group findings by parent section
    const grouped = {};
    const sectionOrder = [];

    for (const [id, values] of Object.entries(findings)) {
      if (!values || Object.keys(values).length === 0) continue;

      const isModule = id.includes('_');
      const baseId = isModule ? id.split('_')[0] : id;
      const parentId = isModule ? (window.ModuleParents?.[baseId] || 'other') : id;

      if (!grouped[parentId]) {
        grouped[parentId] = { fields: {}, modules: [] };
        sectionOrder.push(parentId);
      }

      if (isModule) {
        grouped[parentId].modules.push({ baseId, values });
      } else {
        grouped[parentId].fields = values;
      }
    }

    const lines = [];

    // 2. Render each group
    for (const sectionId of sectionOrder) {
      const group = grouped[sectionId];
      const sectionLines = [];

      // Add lines from main section fields
      if (Object.keys(group.fields).length > 0) {
        sectionLines.push(...getSectionLines(sectionId, group.fields));
      }

      // Add lines from modules
      for (const mod of group.modules) {
        const modLines = getSectionLines(mod.baseId, mod.values);
        if (modLines.length === 0) continue;

        const tmpl = templates[mod.baseId];
        const schema = window.ModuleSchemas?.[mod.baseId];

        if (tmpl?._composite) {
          // Composite modules (like Consolidation) generate their own full sentences
          sectionLines.push(...modLines);
        } else if (schema?.reportTemplate) {
          // 2. Dynamic Sentence Template: "There is @@density, @@location Mass..."
          let sentence = schema.reportTemplate;
          
          // A. Check for "presence" first. If Absent, skip entirely.
          if (mod.values.presence === 'Absent') continue;

          // B. Handle Conditional Groups: (@@fieldId text)
          // Pattern: match parentheses ONLY if they contain at least one @@token.
          // This ensures normal brackets like (comment) are left untouched.
          let tokensReplaced = 0;
          const groupRegex = /\(([^)]*@@[a-zA-Z0-9_]+[^)]*)\)/g;
          sentence = sentence.replace(groupRegex, (match, content) => {
            // Find all tokens in this group
            const tokensInGroup = content.match(/@@[a-zA-Z0-9_]+/g) || [];
            let allPresent = true;
            let result = content;

            for (const token of tokensInGroup) {
              const fId = token.substring(2);
              const fVal = mod.values[fId];
              if (fVal === undefined || fVal === '' || fVal === null) {
                allPresent = false;
                break;
              }
              // Replace token within this group
              let displayVal = (fVal === true) ? 'present' : (fVal === false ? 'absent' : String(fVal));
              displayVal = displayVal.toLowerCase();
              result = result.replace(token, displayVal);
              tokensReplaced++;
            }

            return allPresent ? result : '';
          });

          // C. Replace leftover standalone placeholders
          const standaloneTokens = sentence.match(/@@[a-zA-Z0-9_]+/g) || [];
          for (const token of standaloneTokens) {
            const fId = token.substring(2);
            const fVal = mod.values[fId];
            
            if (fVal !== undefined && fVal !== '' && fVal !== null) {
              let displayVal = (fVal === true) ? 'present' : (fVal === false ? 'absent' : String(fVal));
              displayVal = displayVal.toLowerCase();
              sentence = sentence.replace(token, displayVal);
              tokensReplaced++;
            } else {
              sentence = sentence.replace(new RegExp('[,\\s]*' + token, 'g'), '');
            }
          }
          
          // D. Final cleanup
          sentence = sentence.replace(/\s\s+/g, ' ')  // Double spaces
                             .replace(/^[,\s:]+/, '') // Leading punctuation
                             .replace(/,\s*\./g, '.') // Comma before period
                             .replace(/,\s*,/g, ',')  // Double commas
                             .replace(/:\s*\./g, '.') // Colon before period
                             .trim();

          if (tokensReplaced > 0) {
            const allNormal = modLines.every(l => l.normal);
            if (!sentence.endsWith('.')) sentence += '.';
            sentence = sentence.charAt(0).toUpperCase() + sentence.slice(1);
            sectionLines.push({ text: sentence, normal: allNormal });
          } else {
            // Fallback if no tokens filled but static text exists
            if (tokens.length === 0 && sentence.length > 0) {
               sectionLines.push({ text: sentence, normal: modLines.every(l => l.normal) });
            }
          }
        } else {
          // 3. Generic fallback
          const modSchema = window.ModuleSchemas?.[mod.baseId];
          const modTitle = modSchema?.title || formatLabel(mod.baseId);
          const combinedText = `${modTitle}: ` + modLines.map(l => l.text).join(' ');
          const allNormal = modLines.every(l => l.normal);
          sectionLines.push({ text: combinedText, normal: allNormal });
        }
      }

      if (sectionLines.length === 0) continue;

      const sectionSchema = window.SectionSchemas?.[sectionId];
      const heading = (sectionSchema?.title || formatLabel(sectionId)).toUpperCase();
      lines.push({ type: 'heading', text: heading });
      for (const line of sectionLines) {
        lines.push({ type: 'line', text: line.text, normal: line.normal });
      }
    }

    if (lines.length === 0) {
      output.innerHTML = `<span style="color:var(--text-muted);font-size:12px">
        Report will appear here as you fill in findings…</span>`;
      return;
    }

    output.innerHTML = lines.map(l => {
      if (l.type === 'heading') {
        return `<div class="report-section-title">${l.text}</div>`;
      }
      const cls = l.normal === true ? 'report-normal'
        : l.normal === false ? 'report-abnormal'
          : '';
      return `<div class="report-line ${cls}">${l.text}</div>`;
    }).join('');
  }

  // ── Get formatted lines for one section/module ────────────
  function getSectionLines(sectionId, values) {
    const tmpl = templates[sectionId];

    // Custom composite module (e.g. consolidation)
    if (tmpl?._composite) {
      return getCompositeLines(sectionId, values);
    }

    // Get the parent schema to check for required fields
    const parentSchema = window.SectionSchemas?.[sectionId] || window.ModuleSchemas?.[sectionId];
    const requiredList = parentSchema?.required || [];

    const lines = [];

    for (const [fieldId, value] of Object.entries(values)) {
      if (value === '' || value === null || value === undefined) continue;

      // Try rich template first
      const sentence = tmpl?.[fieldId]?.[value];
      if (sentence === null) continue; // explicit skip
      if (sentence) {
        let isNormal = false;
        const schema = window.FieldSchemas?.[fieldId];
        if (schema && schema.default !== undefined) {
          isNormal = (value === schema.default);
        } else {
          isNormal = NORMAL_VALUES.has(value);
        }
        const isRequired = requiredList.includes(fieldId);
        if (isRequired || !isNormal) {
          lines.push({ text: sentence, normal: isNormal });
        }
        continue;
      }

      // Generic fallback: "Field Name: Value." — works for any new JSON module
      const label = formatLabel(fieldId);

      let printValue = value;
      if (typeof value === 'boolean') {
        printValue = value ? 'Yes' : 'No';
      } else if (Array.isArray(value)) {
        if (value.length === 0) continue; // skip empty arrays
        if (value.length === 1) printValue = value[0];
        else if (value.length === 2) printValue = `${value[0]} and ${value[1]}`;
        else printValue = value.slice(0, -1).join(', ') + ', and ' + value[value.length - 1];
      }

      // Determine normal status based on schema default
      let isNormal = false;
      const schema = window.FieldSchemas?.[fieldId];

      if (schema && schema.default !== undefined) {
        if (Array.isArray(value)) {
          const defaultArr = Array.isArray(schema.default) ? schema.default : [];
          if (value.length !== defaultArr.length) {
            isNormal = false;
          } else {
            const sortedVal = [...value].sort();
            const sortedDef = [...defaultArr].sort();
            isNormal = sortedVal.every((v, i) => v === sortedDef[i]);
          }
        } else {
          isNormal = (value === schema.default);
        }
      } else {
        // Fallback if no default is defined in the schema
        isNormal = NORMAL_VALUES.has(value) || value === 'Normal' || value === false;
        if (Array.isArray(value)) {
          isNormal = value.every(v => NORMAL_VALUES.has(v) || v === 'Normal');
        }
      }

      // ── NEW LOGIC ──
      // Required findings: Always show.
      // Optional findings: Only show if NOT normal.
      const isRequired = requiredList.includes(fieldId);
      
      if (isRequired || !isNormal) {
        lines.push({ text: `${label}: ${printValue}.`, normal: isNormal });
      }
    }

    return lines;
  }

  // ── Consolidation composite sentence builder ──────────────
  function getCompositeLines(sectionId, values) {
    const { presence, confidence, side, zone } = values;
    if (!presence || presence === 'Absent') return [];
    if (presence === 'Indeterminate') {
      return [{ text: 'Consolidation is indeterminate.', normal: false }];
    }
    const conf = confidence && confidence !== 'Confident' ? confidence.toLowerCase() + ' ' : '';
    const sideStr = side ? side.toLowerCase() + ' ' : '';
    const zoneStr = zone ? zone.toLowerCase() + ' ' : '';
    const sentence = `There is ${conf}${sideStr}${zoneStr}consolidation.`.replace(/  +/g, ' ');
    return [{ text: sentence, normal: false }];
  }

  // ── Utility: camelCase / kebab-case → "Title Case Label" ─
  function formatLabel(str) {
    return str
      .replace(/[-_]/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/\b\w/g, c => c.toUpperCase());
  }

  // ── Copy report to clipboard ──────────────────────────────
  function copyToClipboard() {
    const output = document.getElementById('report-output');
    const text = output.innerText;
    navigator.clipboard.writeText(text).then(() => {
      App.setStatus('Report copied to clipboard ✓');
      setTimeout(() => App.setStatus('Ready'), 2000);
    });
  }

  return { render, copyToClipboard };
})();
