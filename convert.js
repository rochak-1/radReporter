const fs = require('fs');
const path = require('path');

const rawDir = path.join(__dirname, 'raw');
const schemasDir = path.join(__dirname, 'schemas', 'sections');
const modulesDir = path.join(__dirname, 'modules');
const templatePath = path.join(__dirname, 'schemas', 'template.json');
const indexPath = path.join(__dirname, 'modules', 'index.json');

function parseCSV(text) {
  const lines = text.split(/\r?\n/);
  const result = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    
    const row = [];
    let cur = '';
    let inQuote = false;
    for (let j = 0; j < line.length; j++) {
      if (line[j] === '"') {
        inQuote = !inQuote;
      } else if (line[j] === ',' && !inQuote) {
        row.push(cur);
        cur = '';
      } else {
        cur += line[j];
      }
    }
    row.push(cur);
    while(row.length < 11) row.push('');
    
    result.push({
      parent: row[1]?.trim(),
      finding: row[2]?.trim(),
      description: row[3]?.trim(),
      options: row[4]?.trim(),
      defaultValue: row[5]?.trim(),
      fieldType: row[6]?.trim(),
      trigger: row[7]?.trim(),
      clinicalSignificance: row[8]?.trim(),
      notes: row[9]?.trim(),
      type: row[10]?.trim()
    });
  }
  return result;
}

const files = fs.readdirSync(rawDir).filter(f => f.endsWith('.csv'));

const allModules = new Set();
let existingIndex = [];
if (fs.existsSync(indexPath)) {
  existingIndex = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
  existingIndex.forEach(m => allModules.add(m));
}

let template = { sections: [] };
if (fs.existsSync(templatePath)) {
  template = JSON.parse(fs.readFileSync(templatePath, 'utf-8'));
}
const sectionMap = {};
template.sections.forEach(s => sectionMap[s.id] = s);

for (const file of files) {
  const text = fs.readFileSync(path.join(rawDir, file), 'utf-8');
  const rows = parseCSV(text);
  
  const sectionName = file.replace('.csv', '');
  const sectionId = sectionName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  
  const sectionSchema = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: sectionName,
    type: "object",
    properties: {},
    required: []
  };
  
  const modulesMap = {};

  for (const row of rows) {
    if (!row.finding) continue;
    const isModule = row.type && row.type.toLowerCase() === 'module';
    
    let target = null;
    if (isModule) {
      const modName = row.parent;
      if (!modulesMap[modName]) {
        modulesMap[modName] = {
           $schema: "https://json-schema.org/draft/2020-12/schema",
           id: modName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
           title: modName,
           parentSection: sectionId,
           type: "object",
           properties: {},
           required: []
        };
      }
      target = modulesMap[modName];
    } else {
      target = sectionSchema;
    }
    
    const propKeyClean = row.finding.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+(.)/g, (m, c) => c.toUpperCase());
    
    const prop = {
      type: row.fieldType && row.fieldType.toLowerCase().includes('multi') ? 'array' : 'string',
      title: row.finding,
    };
    
    if (row.description) prop.description = row.description;
    
    if (row.options) {
      const opts = row.options.split('/').map(s => s.trim()).filter(s => s);
      if (opts.length > 0) {
        if (prop.type === 'array') {
          prop.items = { type: 'string', enum: opts };
        } else {
          prop.enum = opts;
        }
      }
    }
    
    if (row.defaultValue) {
      if (prop.type === 'array') {
         prop.default = [row.defaultValue];
      } else {
         prop.default = row.defaultValue;
      }
    }
    
    if (row.clinicalSignificance) prop["x-clinicalSignificance"] = row.clinicalSignificance;
    if (row.notes) prop["x-notes"] = row.notes;
    if (row.type) prop["x-tier"] = row.type;
    
    if (row.trigger && row.trigger.toLowerCase() !== 'always' && row.trigger.trim() !== '') {
      prop["x-trigger"] = row.trigger;
    } else if (row.trigger && row.trigger.toLowerCase() === 'always') {
      target.required.push(propKeyClean);
    }
    
    target.properties[propKeyClean] = prop;
  }
  
  if (Object.keys(sectionSchema.properties).length > 0) {
    const filename = sectionId + '.json';
    fs.writeFileSync(path.join(schemasDir, filename), JSON.stringify(sectionSchema, null, 2));
    
    if (!sectionMap[sectionId]) {
      sectionMap[sectionId] = {
        id: sectionId,
        file: "schemas/sections/" + filename,
        label: sectionName,
        enabled: true
      };
      template.sections.push(sectionMap[sectionId]);
    }
  }
  
  for (const modName in modulesMap) {
    const mod = modulesMap[modName];
    const filename = mod.id + '.json';
    fs.writeFileSync(path.join(modulesDir, filename), JSON.stringify(mod, null, 2));
    allModules.add(mod.id);
  }
}

fs.writeFileSync(indexPath, JSON.stringify(Array.from(allModules), null, 2));
fs.writeFileSync(templatePath, JSON.stringify(template, null, 2));

console.log("Conversion complete.");
