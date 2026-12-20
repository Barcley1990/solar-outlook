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

Use [options.example.json](options.example.json) as a guide. Its values are synthetic. Replace the example entity IDs with those from your installation. Supervisor writes the settings to `/data/options.json`. Restart the app after changing them.

| Options | Values |
| --- | --- |
| `latitude`, `longitude`, `elevation`, `timezone` | Decimal degrees, elevation in meters, and an IANA time zone |
| `peak_kwp`, `azimuth`, `tilt` | Rated PV output in kWp, bearing clockwise from north, and roof slope from horizontal in degrees |
| `house_energy`, `house_power` | Household energy meter with hourly statistics and live household power |
| `pv_energy`, `pv_power` | Cumulative PV production meter with hourly statistics and live PV output |
| `battery_soc`, `battery_capacity` | Battery state of charge in percent and energy capacity |
| `wall_energy`, `wall_power` | Set both only if your household meter includes EV charging. Otherwise omit both. |
| `reserve_enabled`, `reserve_soc` | Optional backup reserve switch and reserve percentage. Omit both to assume a 0% reserve. |
| `history_days`, `live_minutes` | Consumption history in days and duration of the live adjustment in minutes. Set the latter to 0 to use the model immediately. |
| `system_loss`, `charge_efficiency`, `discharge_efficiency` | PV system losses and battery charging and discharging efficiencies, all in percent |

Use Wh or kWh for energy and capacity and W or kW for power.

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
