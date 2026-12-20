<img src="addon/icon.png" alt="Solar Outlook" width="96" height="96">

# Solar Outlook

**Will my home battery reach 100% before sunset?** Solar Outlook estimates when it will finish charging, how much solar energy remains today, and how much electricity the house will use by sunset.

The app runs on Home Assistant Supervisor, even when the dashboard is closed. It publishes a forecast every minute. The optional dashboard card shows the expected battery level at the end of each hour. The card and notifications currently use German. Existing entity IDs and the app slug stay compatible with earlier installations.

## Installation

You need Home Assistant with Supervisor on an `aarch64` or `amd64` system, access to the Home Assistant configuration directory, and hourly Recorder statistics for the energy meters. The app also needs internet access to [Open-Meteo](https://open-meteo.com/en/docs).

1. Open the Home Assistant app store, open **Repositories** from the menu, and add `https://github.com/Barcley1990/solar-outlook`. Install **Solar Outlook**.
2. Open **Configuration**, enter your [settings](#configuration), and save them. If you are upgrading from version 1.1, enter the site and entity settings before starting the new version.
3. Copy [pv-prognose.yaml](pv-prognose.yaml) to `/config/templates/05-pv-prognose.yaml`. The file contains a list of template definitions. If you already use `template: !include_dir_merge_list templates`, the file is picked up automatically. Otherwise, merge the definitions into your existing `template` list or add the include if you have no template section.
4. Check the Home Assistant configuration and reload the template entities. Start Solar Outlook and enable **Start on boot**.
5. Check `sensor.pv_prognose_status` in **Developer tools → States** after the first update. A healthy forecast reports `OK`.

For local development, copy the contents of [addon/](addon/) to `/addons/pv_prognose/` and reload the app store. The local app ID is `local_pv_prognose`. Run only one instance per Home Assistant installation, as both installation methods publish the same event.

### Dashboard card

1. Copy [pv-prognose.js](pv-prognose.js) to `/config/www/wall-tablet/pv-prognose.js`.
2. Register `/local/wall-tablet/pv-prognose.js?v=4` as a JavaScript module under dashboard resources. Update the existing resource if you have an earlier version.
3. Reload the dashboard and add a manual card with this configuration.

```yaml
type: custom:tablet-pv-forecast
```

## Configuration

Enter six required settings. Use entity IDs for the three meters. For a fixed battery capacity, create a number helper with a unit of Wh or kWh.

| Required setting | Value |
| --- | --- |
| `peak_kwp` | Total rated panel power in kWp |
| `azimuth` | Panel direction clockwise from north in degrees |
| `tilt` | Panel angle above horizontal in degrees |
| `house_energy` | Total household consumption in Wh or kWh with hourly Recorder statistics |
| `battery_soc` | Current battery charge in percent |
| `battery_capacity` | Usable battery capacity in Wh or kWh |

### Optional settings

| Settings | Behavior when omitted |
| --- | --- |
| `latitude`, `longitude`, `elevation`, `timezone` | Each missing value comes from Home Assistant at startup. The app sends the resulting location and time zone to Open-Meteo. |
| `house_power`, `pv_power` | Historical consumption and weather data provide independent estimates. Add either live sensor in W or kW to improve the near-term forecast. |
| `pv_energy` | The card shows remaining solar production only. Add a cumulative meter in Wh or kWh with hourly statistics to see production so far and the daily total. |
| `wall_energy`, `wall_power` | Consumption includes EV charging if the household meter includes it. Set the EV energy meter to subtract charging from history. To adjust live demand, also set both power sensors for the house and charger. |
| `reserve_enabled`, `reserve_soc` | The model assumes no reserve. Set both the reserve switch and percentage entity to model a backup reserve. |
| `history_days`, `live_minutes` | The model uses up to 28 days of history and fades out live readings over 30 minutes. Set `live_minutes` to 0 to disable the adjustment. |
| `system_loss`, `charge_efficiency`, `discharge_efficiency` | PV losses default to 14%. Charge and discharge efficiencies each default to 95%. |

[The full example](options.example.json) uses synthetic values. Replace the example entity IDs with your own. Restart the app after changing settings.

## How the forecast works

Solar Outlook refreshes the irradiance and temperature forecast every 30 minutes and reads hourly energy statistics every hour. It estimates PV output from irradiance on the tilted roof, module temperature, rated output, and system losses.

When an EV charger is configured, the app subtracts its energy use from each matching hour. It skips hours with missing readings or a negative difference. For each hour, it takes the median for weekdays or weekends. With fewer than three matching samples, it uses all available days for that hour.

Live readings initially carry the most weight. Their influence decreases linearly over the configured interval. If live charger power is missing, the model uses the historical household profile.

The simulation starts at the measured state of charge and advances in five-minute steps until sunset. It assumes no further EV charging and accounts for the configured reserve and battery efficiencies. Shading, unexpected loads, and inverter limits can affect the result. The app does not control the battery or charger.

## Sensors and alerts

The template sensors listen for `tablet_pv_forecast` events.

| Entity | Meaning |
| --- | --- |
| `sensor.pv_prognose_restproduktion` | Expected remaining PV generation in kWh. The `forecast` attribute contains the hourly projection. |
| `sensor.pv_prognose_speicher_sonnenuntergang` | Expected battery percentage at sunset. Unavailable after sunset. |
| `sensor.pv_prognose_vollzeitpunkt` | Estimated time of full charge. Unknown if the battery is already full or will not fill today. |
| `sensor.pv_prognose_status` | Current status and the severity of any warning or error |

Home Assistant displays a persistent notification for a warning or error and clears it when the status returns to `OK`. The card also shows the reason.

- Missing live power readings cause the app to use historical demand or modeled PV output. If the PV counter is missing, the card omits production so far and the daily total.
- Invalid weather, insufficient statistics, missing battery data, or an unknown configured reserve can prevent a forecast. The app retries after one minute. It detects a weather outage on the next scheduled fetch.
- If neither household nor PV power has reported for five minutes, the app treats the readings as stale. A single frozen but plausible value can go undetected.
- Home Assistant checks for missing reports every minute. The card hides data older than three minutes. Automations should check the status and the age of `forecast.now`, a Unix timestamp in milliseconds. If Home Assistant itself is offline, it cannot issue a local alert.

## Privacy and development

The app sends location, elevation, roof orientation, and time zone to Open-Meteo. Household readings and device IDs stay within Home Assistant. The app uses the Supervisor API token and opens no listening port. Keep real settings and exported data outside this repository.

Run the test suite from the repository root with Node.js 24.

```sh
node --test *.test.mjs
```
