const Configstore = require('configstore').default || require('configstore');
const path = require('path');
const os = require('os');

class Config {
  constructor() {
    this.config = new Configstore('genofx', {
      version: '1.0.0',
      profiles: {
        default: {
          token: null,
          workspaceId: null,
          apiUrl: 'https://api.genofx.com'
        }
      },
      currentProfile: 'default'
    });
  }

  getCurrentProfile() {
    const profileName = this.config.get('currentProfile');
    return this.config.get(`profiles.${profileName}`);
  }

  setProfile(profileName, data) {
    const profiles = this.config.get('profiles');
    profiles[profileName] = { ...profiles[profileName], ...data };
    this.config.set(`profiles.${profileName}`, profiles[profileName]);
  }

  setCurrentProfile(profileName) {
    if (!this.config.get(`profiles.${profileName}`)) {
      throw new Error(`Profile "${profileName}" does not exist`);
    }
    this.config.set('currentProfile', profileName);
  }

  getToken() {
    return this.getCurrentProfile().token;
  }

  setToken(token) {
    const profile = this.getCurrentProfile();
    this.setProfile(this.config.get('currentProfile'), { ...profile, token });
  }

  getWorkspaceId() {
    return this.getCurrentProfile().workspaceId;
  }

  setWorkspaceId(workspaceId) {
    const profile = this.getCurrentProfile();
    this.setProfile(this.config.get('currentProfile'), { ...profile, workspaceId });
  }

  getApiUrl() {
    return this.getCurrentProfile().apiUrl || 'https://api.genofx.com';
  }

  listProfiles() {
    return Object.keys(this.config.get('profiles'));
  }

  deleteProfile(profileName) {
    if (profileName === 'default') {
      throw new Error('Cannot delete default profile');
    }
    
    const profiles = this.config.get('profiles');
    delete profiles[profileName];
    this.config.set('profiles', profiles);
    
    // If current profile was deleted, switch to default
    if (this.config.get('currentProfile') === profileName) {
      this.config.set('currentProfile', 'default');
    }
  }
}

module.exports = new Config();