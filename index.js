const HID = require('node-hid');
const EventEmitter = require('events');

const VENDOR_ID = 0x28DE;
const PRODUCT_ID_BLE = 0x1106;     // Bluetooth
const PRODUCT_ID_WIRED = 0x1102;   // Micro-USB Cable
const PRODUCT_ID_DONGLE = 0x1142;  // Wireless Receiver (Dongle)

class SteamController extends EventEmitter{
    constructor(){
        super();
        this.activeConnections = [];
        this.updateInterval = null;
        
        // The button states
        this.state = {
            A: false, B: false, X: false, Y: false,
            lpadX: 0, lpadY: 0, lpadTouched: false,
            rpadX: 0, rpadY: 0, rpadTouched: false,
            ltrigger: 0, rtrigger: 0, LB: false, RB: false,
            LGrip: false, RGrip: false, Start: false, Back: false,
            Steam: false, joystickX: 0, joystickY: 0, isJoystickMoving: false,
            isJoystickPressed: false,
        };
    }

    connect(){
        const devices = HID.devices().filter(d => 
            d.vendorId === VENDOR_ID && 
            (d.productId === PRODUCT_ID_BLE || d.productId === PRODUCT_ID_WIRED || d.productId === PRODUCT_ID_DONGLE)
        );

        if (devices.length === 0) {
            console.error("No Steam Controller found. Please be sure you connected it properly and make sure Steam is running in the background.");
            return false;
        }

        let connectionSuccess = false;

        devices.forEach((dev) => {
            try {
                const controller = new HID.HID(dev.path);
                
                controller.on('error', (err) => {
                    
                });

                controller.on('data', (data) => {
                    if (data[0] === 0x03) { // Bluetooth mode.
                        // The 3rd byte changes from 0x04 and 0x10 depending if the current input is analog or a regular button input.
                        if ((data[2] & 0x04) || (data[2] & 0x10)) {
                            
                            if (data[2] & 0x01) return; // So we don't get confused with heartbeat packets.
                            
                            // We use a pointer to move across the byte stream because Bluetooth LE loves to move values around to save space and power.
                            // We add the pointer value depending on how many bytes that button / analog input needs.
                            let ptr = 4; // start at 4 so we can skip the unnecessary bluetooth crap.

                            // --- 1. BUTTONS ---
                            // 0x10 in byte 2 means there is a button being pressed.
                            if (data[2] & 0x10) {
                                let b1 = data[ptr];
                                let b2 = data[ptr + 1];
                                let b3 = data[ptr + 2];
                                
                                this.state.A = (b1 & 0x80) !== 0; 
                                this.state.X = (b1 & 0x40) !== 0;
                                this.state.B = (b1 & 0x20) !== 0;
                                this.state.Y = (b1 & 0x10) !== 0;

                                this.state.LB = (b1 & 0x08) !== 0;
                                this.state.RB = (b1 & 0x04) !== 0;
                                this.state.LGrip = (b2 & 0x80) !== 0;
                                this.state.RGrip = (b3 & 0x01) !== 0;
                                this.state.Back = (b2 & 0x10) !== 0; 
                                this.state.Start = (b2 & 0x40) !== 0;
                                this.state.Steam = (b2 & 0x20) !== 0;
                                this.state.isJoystickPressed = (b3 & 0x40) !== 0;

                                ptr += 4; // buttons add 4 bytes so we shift the pointer.
                            }

                            // --- 2. TRIGGERS ---
                            // 0x20 on byte 2 means triggers are pulled. 
                            if (data[2] & 0x20) {
                                this.state.ltrigger = data.readUInt8(ptr);
                                this.state.rtrigger = data.readUInt8(ptr + 1);
                                ptr += 2; // triggers take 2 bytes, so we shift the pointer.
                            }

                            // --- 3. JOYSTICK ---
                            // 0x80 on byte 2 means joystick is moving. 
                            if (data[2] & 0x80) {
                                this.state.isJoystickMoving = true;
                                this.state.joystickX = data.readInt16LE(ptr);
                                this.state.joystickY = data.readInt16LE(ptr + 2);
                                ptr += 4; // joystick takes 4 bytes, so we shift the pointer.
                            } else if (data[2] & 0x10) {
                                // only reset the joystick if a clean state update says it's not moving
                                this.state.isJoystickMoving = false;
                            }

                            // --- 4. LEFT TRACKPAD ---
                            // 0x01 on byte 3 means that the left trackpad is moving.
                            if (data[3] & 0x01) {
                                this.state.lpadX = data.readInt16LE(ptr);
                                this.state.lpadY = data.readInt16LE(ptr + 2);
                                this.state.lpadTouched = true;
                                ptr += 4; // shift it to the next sensor.
                            } else if (data[2] & 0x10) {
                                this.state.lpadTouched = false;
                                this.state.lpadX = 0;
                                this.state.lpadY = 0;
                            }

                            // --- 5. RIGHT TRACKPAD ---
                            // 0x02 on byte 3 means that the right trackpads moving.
                            if (data[3] & 0x02) {
                                this.state.rpadX = data.readInt16LE(ptr);
                                this.state.rpadY = data.readInt16LE(ptr + 2);
                                this.state.rpadTouched = true;
                                ptr += 4;
                            } else if (data[2] & 0x10) {
                                this.state.rpadTouched = false;
                                this.state.rpadX = 0;
                                this.state.rpadY = 0;
                            }
                        }
                    }

                    else if(data[0] === 0x01 && data[2] === 0x01) // If the first byte is 0x01 that means the controller is in USB mode. Third bytes 0x01 so that means that there is a button update.
                    {
                        // Because USB is uncompressed, the data doesn't shift. So we don't need to use ptr, we can just hard code it.
                        // Button values are basically same the across bluetooth and usb.

                        // --- BUTTONS (Bytes 8, 9, 10) ---
                        let b1 = data[8]; let b2 = data[9]; let b3 = data[10];
                        
                        this.state.A = (b1 & 0x80) !== 0; this.state.X = (b1 & 0x40) !== 0;
                        this.state.B = (b1 & 0x20) !== 0; this.state.Y = (b1 & 0x10) !== 0;
                        this.state.LB = (b1 & 0x08) !== 0; this.state.RB = (b1 & 0x04) !== 0;
                        
                        this.state.LGrip = (b2 & 0x80) !== 0; this.state.RGrip = (b3 & 0x01) !== 0;
                        this.state.Back = (b2 & 0x10) !== 0; this.state.Start = (b2 & 0x40) !== 0;
                        this.state.Steam = (b2 & 0x20) !== 0;

                        // --- TRIGGERS (Bytes 11 and 12) ---
                        this.state.ltrigger = data[11];
                        this.state.rtrigger = data[12];

                        // --- JOYSTICK & LEFT TRACKPAD (Share Bytes 16-19) ---
                        // In usb mode left trackpad and joystick use the same memory space. We look at byte 10 to tell them apart.
                        if (b3 & 0x08) { // if its 80 that means left trackpad is in-use.
                            this.state.lpadTouched = true;
                            this.state.isJoystickMoving = false;
                            this.state.lpadX = data.readInt16LE(16);
                            this.state.lpadY = data.readInt16LE(18);
                        }
                        else {
                            this.state.lpadTouched = false;
                            this.state.lpadX = 0;
                            this.state.lpadY = 0;

                            // if its not the pad then its the joystick.
                            this.state.joystickX = data.readInt16LE(16);
                            this.state.joystickY = data.readInt16LE(18);
                            this.state.isJoystickPressed = (b3 & 0x42) != 0;
                            this.state.isJoystickMoving = (this.state.joystickX !== 0 || this.state.joystickY !== 0);
                        }

                        // --- RIGHT TRACKPAD (Always Bytes 20-23) ---
                        // if byte 10 is 0x10 that means the right trackpads in-use.
                        if (b3 & 0x10) {
                            this.state.rpadTouched = true;
                            this.state.rpadX = data.readInt16LE(20);
                            this.state.rpadY = data.readInt16LE(22);
                        } else {
                            this.state.rpadTouched = false;
                            this.state.rpadX = 0;
                            this.state.rpadY = 0;
                        }
                    }
                });
                
                this.activeConnections.push(controller);
                connectionSuccess = true;

            } catch (err) { 
            }
        });
        
        if (connectionSuccess) {
            this.updateInterval = setInterval(() => {
                this.emit('update', this.state);
            }, 33);
            return true;
        } else {
            return false;
        }
    }
    
    disconnect(){
        if (this.updateInterval) clearInterval(this.updateInterval);
        
        this.activeConnections.forEach(conn => {
            try { conn.close(); } catch(e) {}
        });
        this.activeConnections = [];
    }
}

module.exports = SteamController;