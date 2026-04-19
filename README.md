# Overview
This project allows you to get which inputs are pressed on your Steam Controller. No need for additional software (other than Steam).

Special thanks to folks over at [VSCView](https://github.com/Nielk1/VSCView) this project wouldn't have been possible without their awesome work!

# Installation
    npm i steamcontrollernode

# Example
You need Steam running in the background for this to work.

    const SteamController = require('steamcontrollernode');

    const controller = new SteamController();

    if (controller.connect()) {
      console.log("Connected!");
    
      controller.on('update', (state) => {
          console.log(state); // Prints all buttons, triggers, and trackpad X/Y
      });

      controller.on('error', (err) => {
          console.log("Controller disconnected:", err);
      });
    }
