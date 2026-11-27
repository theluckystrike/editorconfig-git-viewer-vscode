'use strict';
module.exports = {
  prefix: 'zovoEdcfgview',
  triesKey: 'zovoEdcfgview.proTrial',
  slot: '#protools',
  tools: [
    { id: 'auditRepoConfig', title: 'Audit EditorConfig & Git hygiene', command: 'zovoEdcfgview.auditRepoConfig' },
    { id: 'diffRepoConfigs', title: 'Compare two EditorConfig or Git configs', command: 'zovoEdcfgview.diffRepoConfigs' },
    { id: 'exportRepoInventory', title: 'Export EditorConfig & Git inventory', command: 'zovoEdcfgview.exportRepoInventory' },
  ],
};
