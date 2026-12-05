<template>
  <div class="container">
    <div class="item">
      <h4 v-if="peers.length">SSDP Devices</h4>
      <p v-for="peer in peers" v-bind:key="peer.url"><a target="_blank" v-bind:href="peer.url">{{peer.name}}</a></p>
    </div>
    <div class="item">
      <h4>Current Device</h4>
      <p>Uptime: {{ formattedUptime }}</p>
      <p>Release: {{build}}</p>
      <p>IP address: {{ip}}</p>
      <p>MAC address: {{mac}}</p>
      <p>MQTT server: {{mqtthost}}</p>
      <p>MQTT topic: {{mqtttopic}}</p>
      <p>Device short name: {{shortName}}</p>
      <p>Web app URL root: {{webapp}}</p>
      <p>Chipset: {{chipset}}</p>
      <p>Flags: {{flags}}</p>
      <p>Version: {{currentversion}} <span v-html="lateststr"></span></p>
      <p v-if="error">Error: {{error}}</p>
      <h4>Export Current Template</h4>
      <p>Please complete all missing details before submitting a new template to <a href="https://www.elektroda.com/rtvforum/forum390.html" target="_blank" rel="noopener noreferrer">Elektroda</a>.</p>
	  <textarea id="deviceTemplate"  placeholder="Template will appear here. If this box is empty, template generation may have failed." style="vertical-align: top; width: 300px; height:500px"></textarea>
    <br>
          <button @click="getTemplateAsFile">Download template</button>
          <button @click="getTemplateAsClipboard">Copy to clipboard</button>

    </div>

    <div class="item" v-if="supportsClientDeviceDB" style="width: 300px;">
      <h4>Device Templates</h4>
	  <p>Here you can apply an existing template (configuration) to your device. The template list is loaded from <a href="https://openbekeniot.github.io/webapp/devicesList.html">here</a>. </p>
	  <p>If you have questions, please ask on our forum <a href="https://www.elektroda.com/rtvforum/forum390.html">here</a>. </p>
      Chipset:
      <select v-model="selectedChipset">
        <option v-for="chip in chipsets" :value="chip" :key="chip">{{chip}}</option>
      </select>
      {{ (filteredDevices || []).length - 1 }} devices
      <br/><br/>

      <select v-model="selectedDevice" style="width: 250px;">
        <option v-for="dev in filteredDevices" :value="dev" :key="dev">{{ getDeviceDisplayName(dev) }}</option>
      </select>

      <div>
        <device :selected-device="selectedDevice" style="margin: 10px 0"></device>
        <div v-if="selectedDevice">
          <button @click="useDevice">Copy Device Settings</button>
        </div>
        <div v-else>Select a device from the drop-down list.</div>
      </div>
    </div>

    <div class="item" style="width: 300px;">
      <h4>Pin Settings</h4>
	  <p>Configure your device pins here. Each pin has a main channel and an optional second channel. LED channel order is R, G, B, C, W (first channel is Red, second is Green, etc.).</p>
      <div class="pin-row"><span>Pin</span><span>Role</span><span>Ch 1</span><span>Ch 2</span></div>
      <div class="pin-row" v-for="(role, index) in pins.roles" :key="index">
        <span class="pin-index">{{index}}</span>
        <select v-model="pins.roles[index]">
          <option v-for="(name, index2) in pins.rolenames" :value="index2" :key="index2" :selected="(role == index2)">{{name}}</option>
        </select>
        <input type="number" min="0" max="63" step="1" v-model="pins.channels[index]" :aria-label="'Pin ' + index + ' channel'">
        <input type="number" min="0" max="63" step="1" v-model="pins.channels2[index]" :aria-label="'Pin ' + index + ' second channel'">
      </div>

      <br/>
      <label for="deviceFlag" style="width:75px; display: inline-block;">Flags:</label>&nbsp;<input id="deviceFlag" v-model="deviceFlag" /><br/>
      <select v-model="deviceFlagMode" aria-label="How to apply flags">
        <option value="mask">Replace flags value</option>
        <option value="index">Enable one flag</option>
      </select>
      <p>Leave flags blank to keep the current value.</p>
      <label for="deviceCommand">Startup command:</label><br/>
      <textarea id="deviceCommand" v-model="deviceCommand" placeholder="Leave unchanged" style="width: 280px;"></textarea><br/>

      <button @click="savePins" :disabled="savingPins">Save pin settings</button>
      <p v-if="saveStatus">{{saveStatus}}</p>
      <br/>
	  You may need to reboot the device for changes to take effect.
    </div>
    <div class="item" style="width: 300px;">
      <h4>Channel Types</h4>
	  <p>Channel types/roles are primarily used with TuyaMCU devices and are intended for advanced users. They are also useful for creating advanced scriptable devices and for testing.</p>
	  <p>Setting a type for given channel may cause a special control to appear on the main web UI page. For example, a slider for dimmer channel or a radio selection box for a fan speed channel.</p>
	  <p>Do not change these settings unless you understand the implications.</p>
      <div v-for="(role, index) in channelTypes.types" :key="index">
        <span class="channel-index">{{index}}</span>
        <select v-model="channelTypes.types[index]">
          <option v-for="(name, index2) in channelTypes.typenames" :value="index2" :key="index2" :selected="(role == index2)">{{name}}</option>
        </select>
      </div>

      <br/>
      <button @click="saveChannelTypes">Save channel types</button>
      <br/>
    </div>
  </div>
</template>

<script>
  module.exports = {
    components: {
      'device': window.getComponent('device')
    },
    data: ()=>{
      return {
        uptime_s: 0,
        build:'unknown',
        sys:'unknown',
        ip:'unknown',
        mac:'unknown',
        mqtthost:'unknown',
        mqtttopic:'unknown',
        shortName:'unknown',
        webapp:'unknown',
        chipset:'unknown',
        shortStartupCommand:'',
        flags:0,
        supportsClientDeviceDB: false,

        pins:{ rolenames:[], roles:[], channels:[], channels2:[] },
        savedChannels2:[],
        channelTypes:{ typenames:[], types:[] },
        deviceFlag:"",
        deviceFlagMode:"mask",
        deviceCommand: null,
        savingPins: false,
        saveStatus: "",
        deviceTemplate: "",

        error:'',
        interval: null,

        devices: null,
        selectedDevice: null,
        chipsets:[
          "All","BK7231M","BK7231N","BK7231T","BK7238","BK7252","BK7252N","BL2028N","BL602","ECR6600","ESP32","ESP32C2","ESP32C3","ESP8266","ESP8285","LN8825","LN882H","RDA5981","RTL8710AM","RTL8710B","RTL87X0C","T34","TR6260","TXW81X","W600","W800","XR806","XR809","XR872"
        ],
        selectedChipset: "All",
        releases: [],
        latest: "", // read from github
        latest_base: "", // numeric version extracted from latest
        currentversion: "", // extracted from build
        currentversion_base: "", // numeric version extracted from currentversion
        lateststr: "",

        peers:[],
      }
    },
    computed:{
      /* Returns devices filtered by chipset */
      filteredDevices(){
        if (this.selectedChipset === "All") { return this.devices; }

        //The first value is empty value
        var list = this.devices.filter(item => item === null || item.chip === this.selectedChipset);
        return list;
      },
      formattedUptime(){
        return this.formatUptime(this.uptime_s);
      }
    },
    methods:{
      getinfo(){
        let url = window.device+'/api/info';
        fetch(url)
            .then(response => response.json())
            .then(res => {
                this.uptime_s   = res.uptime_s;
                this.build      = res.build;
                this.sys        = res.sys;
                this.ip         = res.ip;
                this.mac        = res.mac;
                this.mqtthost   = res.mqtthost;
                this.mqtttopic  = res.mqtttopic;
                this.shortName  = res.shortName;
                this.webapp     = res.webapp;
                this.chipset    = res.chipset;
                this.flags      = res.flags;
                this.shortStartupCommand = res.startcmd;
                this.supportsClientDeviceDB = res.supportsClientDeviceDB;

                this.currentversion = this.build.split(' ').pop();
                this.currentversion_base = this.extractBaseVersion(this.currentversion);
                // only get releases the first time.
                if (!this.releases.length){
                  this.getReleases();
                }
                //Only if chip supplied supports SSDP=true or did not supply it at all (backward compatibility)
                if (res.supportsSSDP === undefined || res.supportsSSDP === 1){
                  this.getPeers();
                }
				this.refreshTemplate();
            })
            .catch(err => {
              this.error = err.toString();
              console.error(err)
            }); // Never forget the final catch!

      },

      getPeers(){
        let url = window.device+'/obkdevicelist';
        fetch(url)
          .then(response => response.json())
          .then(res => {
            this.peers = [];
            for (let i = 0; i < res.length; i++){
              let peer = { url:'http://'+res[i].ip, name:res[i].ip };
              this.peers.push(peer);
            }
          });
      },
	  refreshTemplate() {
		const device = {
		  vendor: 'Tuya',
		  bDetailed: '0',
		  name: 'Full Device Name Here',
		  model: 'enter short model name here',
		  chip: 'BK7231T',
		  board: 'TODO',
      flags: 0,
		  keywords : [
				"TODO",
				"TODO",
				"TODO"
			  ],
		  pins : {
			  },
      command: "",
		  image: 'https://obrazki.elektroda.pl/YOUR_IMAGE.jpg',
		  wiki: 'https://www.elektroda.com/rtvforum/topic_YOUR_TOPIC.html',
		};
    device.command = this.shortStartupCommand;
    device.flags = this.flags;
		device.chip = this.chipset;
		//device.pins = 
    for (let i = 0; i < this.pins.roles.length; i++){
			if(this.pins.roles[i] == 0)
			{
				continue;
			}
			if(this.pins.roles[i] == undefined)
			{
				continue;
			}
			let rName = this.pins.rolenames[this.pins.roles[i]];
			let ch1 = 0;
      if(this.pins.channels && i < this.pins.channels.length)
      {
          ch1 = this.pins.channels[i];
      }
			//let obj = { "5", "Relay;1" };
			device.pins[i] = rName+";"+ch1;
      if(this.pins.channels2 && i < this.pins.channels2.length)
      {
			  let ch2 = this.pins.channels2[i];
        device.pins[i] += ";"+ch2;
      }
    }
		deviceTemplate = JSON.stringify(device, null, 2);
		// fix for not working textArea for me?
		this.deviceTemplateElement.value = deviceTemplate;
	  },
      getPins(){
        let url = window.device+'/api/pins';
        return fetch(url)
            .then(response => response.json())
            .then(res => {
              res.channels2 = res.roles.map((role, index) => (res.channels2 || [])[index] || 0);
              this.pins = res;
              this.savedChannels2 = res.channels2.slice();
			  this.refreshTemplate();
            })
            .catch(err => {
              this.error = err.toString();
              console.error(err)
            }); // Never forget the final catch!

      },
      getChannelTypes(){
        let url = window.device+'/api/channelTypes';
        fetch(url)
            .then(response => response.json())
            .then(res => {
              this.channelTypes = res;
			  this.refreshTemplate();
            })
            .catch(err => {
              this.error = err.toString();
              console.error(err)
            }); // Never forget the final catch!

      },
      parsePinChannel(value) {
        const text = value == null ? "0" : String(value).trim();
        if(!/^\d+$/.test(text) || Number(text) > 63) {
          throw new Error("Pin channels must be integers from 0 to 63.");
        }
        return Number(text);
      },
      getFlagCommand(value, mode) {
        if(value == null || String(value).trim() === "") {
          return "";
        }
        const text = String(value).trim().replace(/^0+(?=\d)/, "");
        if(mode === "index") {
          if(!/^\d+$/.test(text) || Number(text) > 63) {
            throw new Error("The flag index must be an integer from 0 to 63.");
          }
          return "SetFlag " + Number(text) + " 1";
        }
        const maxFlags = "18446744073709551615";
        if((typeof value !== "string" && !Number.isSafeInteger(value)) ||
            !/^\d+$/.test(text) || text.length > maxFlags.length ||
            (text.length === maxFlags.length && text > maxFlags)) {
          throw new Error("Flags must be an unsigned 64-bit decimal value. Use a string in templates.");
        }
        return "Flags " + text;
      },
      async savePins() {
        if(this.savingPins) return;
        this.savingPins = true;
        this.error = "";
        this.saveStatus = "";
        try {
          const roles = this.pins.roles.map(role => {
            const value = Number(role);
            if(!Number.isInteger(value) || value < 0 || value >= this.pins.rolenames.length) {
              throw new Error("Select a valid role for each pin.");
            }
            return value;
          });
          const channels = roles.map((role, index) => this.parsePinChannel(this.pins.channels[index]));
          const channels2 = roles.map((role, index) => this.parsePinChannel((this.pins.channels2 || [])[index]));
          const flagCommand = this.supportsClientDeviceDB ? this.getFlagCommand(this.deviceFlag, this.deviceFlagMode) : "";
          const startupCommand = this.deviceCommand;
          const post = async (path, body) => {
            const response = await fetch(window.device + path, { method: 'POST', body });
            const result = await response.text();
            if(!response.ok) {
              throw new Error("Saving pin settings failed (HTTP " + response.status + "): " + result);
            }
          };

          if(flagCommand) {
            await post('/api/cmnd', flagCommand);
          }
          for(let pin = 0; pin < roles.length; pin++) {
            if(channels2[pin] !== (this.savedChannels2[pin] || 0)) {
              await post('/api/cmnd', "SetPinChannel " + pin + " " + channels[pin] + " " + channels2[pin]);
              this.savedChannels2[pin] = channels2[pin];
            }
          }
          // Role initialization reads the channels and flags already configured.
          await post('/api/pins', JSON.stringify({ channels, roles }));
          // Apply the command last, after its pins, channels and flags are ready.
          if(this.supportsClientDeviceDB && startupCommand !== null) {
            await post('/api/pins', JSON.stringify({ deviceCommand: startupCommand }));
            const response = await fetch(window.device + '/api/info');
            if(!response.ok) {
              throw new Error("Could not verify the startup command (HTTP " + response.status + ").");
            }
            const info = await response.json();
            if(info.startcmd !== startupCommand) {
              throw new Error("The startup command was not saved exactly. Update the device firmware and try again.");
            }
          }
          this.saveStatus = "Pin settings saved.";
        } catch(err) {
          this.error = err.toString();
          console.error(err);
        } finally {
          this.savingPins = false;
        }
      },
      saveChannelTypes() {
        let tosave = {};

        for (let i = 0; i < this.channelTypes.types.length; i++){
          this.channelTypes.types[i] = +this.channelTypes.types[i];
        }
        tosave.types = this.channelTypes.types;

        let url = window.device+'/api/channelTypes';
        fetch(url, {
                method: 'POST',
                body: JSON.stringify(tosave),
            })
            .then(response => response.json())
            .then(res => {
              this.error = JSON.stringify(res);
            })
            .catch(err => {
              this.error = err.toString();
              console.error(err)
            }); // Never forget the final catch!

        console.log('would save',this.channelTypes);
      },
      getRoleIndex(role){
        const aliases = {
          relay: "rel", relay_n: "rel_n", button: "btn", button_n: "btn_n",
          sm2135_dat: "sm2135dat", sm2135_clk: "sm2135clk",
          sm2235_dat: "sm2235dat", sm2235_clk: "sm2235clk",
          cht8305_sda: "cht83xx_sda", cht8305_sck: "cht83xx_sck", none: ""
        };
        const normalize = name => {
          const key = name.trim().toLowerCase();
          return Object.prototype.hasOwnProperty.call(aliases, key) ? aliases[key] : key;
        };
        return this.pins.rolenames.findIndex(name => normalize(name) === normalize(role));
      },
      getTemplateAsFile() {  
        let baseName = "Unnamed";
        if(this.shortName != undefined && this.shortName.length > 0) {
          baseName = this.shortName;
        } else {
          baseName = this.mqtttopic;
        }
        let text = this.deviceTemplateElement.value;
        let timestamp = new Date().toLocaleString().replace(/[:/]/g, '-');
        timestamp = timestamp.replace(", ","_");
        const filename = `${baseName}_${timestamp}.json`;
        const blob = new Blob([text], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.setAttribute('download', filename);
        a.setAttribute('href', url);
        a.click();
        URL.revokeObjectURL(url);
      },
      getTemplateAsClipboard() {
        this.deviceTemplateElement.select();
        document.execCommand('copy');
        this.deviceTemplateElement.blur();
      },
      useDevice(){
        if(this.selectedDevice === null) return;
        this.error = "";
        this.saveStatus = "";
        try {
          const newPinsRoles = this.pins.roles.map(() => 0);
          const newPinsChannels = this.pins.roles.map(() => 0);
          const newPinsChannels2 = this.pins.roles.map(() => 0);
          const devicePins = this.selectedDevice.pins || {};
          for(const pin in devicePins) {
            if(!/^\d+$/.test(pin) || Number(pin) >= newPinsRoles.length) {
              throw new Error("Pin " + pin + " is not available on this device.");
            }
            const [role, channel = "0", channel2 = "0"] = devicePins[pin].split(";").map(value => value.trim());
            const roleIndex = this.getRoleIndex(role);
            if(roleIndex < 0) {
              throw new Error("Pin role " + role + " is not available on this device.");
            }
            newPinsRoles[Number(pin)] = roleIndex;
            newPinsChannels[Number(pin)] = this.parsePinChannel(channel || "0");
            newPinsChannels2[Number(pin)] = this.parsePinChannel(channel2 || "0");
          }
          const hasMask = this.selectedDevice.flags != null && String(this.selectedDevice.flags).trim() !== "";
          const flagMode = hasMask ? "mask" : "index";
          const flagValue = hasMask ? this.selectedDevice.flags : this.selectedDevice.flag;
          this.getFlagCommand(flagValue, flagMode);
          const command = this.selectedDevice.command == null ? null : this.selectedDevice.command;
          if(command !== null && typeof command !== "string") {
            throw new Error("The startup command must be a string.");
          }

          this.pins.roles = newPinsRoles;
          this.pins.channels = newPinsChannels;
          this.pins.channels2 = newPinsChannels2;
          this.deviceFlag = flagValue == null ? "" : String(flagValue);
          this.deviceFlagMode = flagValue == null ? "mask" : flagMode;
          this.deviceCommand = command;
        } catch(err) {
          this.error = err.toString();
        }
      },
      getDevices(){
        fetch(window.root + "devices.json")
          .then(response => response.json())
          .then(data => {
            this.devices = data.devices.sort((a,b) => {
              const nameA = this.getDeviceDisplayName(a).toLowerCase();
              const nameB = this.getDeviceDisplayName(b).toLowerCase();
              return nameA < nameB ? -1 : (nameA > nameB ? 1: 0);
            });

            this.devices.unshift(null); //Empty placeholder
          })
          .catch(err => {
              this.error = err.toString();
              console.error(err)
            });
      },
      extractBaseVersion(input){
        if (input === undefined || input === null) return "";
        const s = String(input);

        // Extract the first dotted numeric sequence (e.g. 1.18.245) from:
        // "1.18.245_hlw8112", "v1.18.245", "Release 1.18.245", etc.
        const m = s.match(/(\d+(?:\.\d+){1,4})/);
        return m ? m[1] : "";
      },
      compareVersions(a, b){
        const pa = String(a).split('.').map(x => parseInt(x, 10));
        const pb = String(b).split('.').map(x => parseInt(x, 10));

        const len = Math.max(pa.length, pb.length);
        for (let i = 0; i < len; i++){
          const av = (pa[i] || 0);
          const bv = (pb[i] || 0);
          if (av > bv) return 1;
          if (av < bv) return -1;
        }
        return 0;
      },
      getReleases(){
        let base = "https://api.github.com/repos/openshwprojects/OpenBK7231T_App/releases";
        fetch(base)
          .then(response => response.json())
          .then(data => {

            // If GitHub returns an error object (rate limit, etc.), do not break the UI
            if (!Array.isArray(data) || !data.length){
              this.lateststr = "";
              return;
            }

            this.releases = data;

            const rel = data.find(r => r && !r.draft && !r.prerelease) || data[0];

            this.latest = rel.name || "";
            this.latest_base = this.extractBaseVersion(this.latest);

            this.lateststr = "";

            if (this.latest_base && this.currentversion_base){
              if (this.compareVersions(this.latest_base, this.currentversion_base) > 0){
                this.lateststr = `(<a href="${rel.html_url}" target="_blank" rel="noopener noreferrer">${this.latest_base}</a> available)`;
              }
              return;
            }

            // Fallback to old behaviour if we couldn't extract versions
            if (this.latest && this.latest !== this.currentversion){
              this.lateststr = `(<a href="${rel.html_url}" target="_blank" rel="noopener noreferrer">${this.latest}</a> available)`;
            }
          })
          .catch(err => {
              this.error = err.toString();
              console.error(err)
            });
      },
      formatUptime(totalSeconds){
        let s = Math.max(0, Math.floor(Number(totalSeconds) || 0));

        // Note: months/years are approximate (30-day months, 365-day years)
        const units = [
          ["year",   365 * 24 * 3600],
          ["month",   30 * 24 * 3600],
          ["week",     7 * 24 * 3600],
          ["day",          24 * 3600],
          ["hour",             3600],
          ["minute",             60],
          ["second",              1],
        ];

        const parts = [];
        for (const [name, size] of units) {
          const value = Math.floor(s / size);
          s -= value * size;

          // Omit zero units, but always show seconds if nothing else is present
          if (value === 0 && !(name === "second" && parts.length === 0)) continue;

          parts.push(`${value} ${name}${value === 1 ? "" : "s"}`);
        }

        return parts.join(", ");
      },
      getDeviceDisplayName(dev){
        //The first option is a placeholder with null value
        return dev ? dev.vendor + " " + dev.name : "";
      }
    },
    mounted (){
        this.msg = 'fred';
        console.log('mounted controller');
		    this.deviceTemplateElement = document.getElementById("deviceTemplate");
        this.getPins();
        this.getChannelTypes();
        this.getinfo();
        this.getDevices();
        this.interval = setInterval(()=>{
          this.getinfo();
        }, 10000);
    },
    destroyed(){
      clearInterval(this.interval);
    }

  }
//@ sourceURL=/vue/info.vue
</script>

<style scoped>
  .container {
    display: flex;
    justify-content: center;
  }

  .item {
    padding: 0 15px;
  }
  .pin-index {
    display: inline-block;
    width: 20px;
  }
  .pin-row {
    display: grid;
    grid-template-columns: 24px minmax(0, 1fr) 50px 50px;
    gap: 4px;
    margin-bottom: 4px;
  }
  .pin-row input, .pin-row select {
    min-width: 0;
    width: 100%;
    box-sizing: border-box;
  }
</style>
