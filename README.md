# Precipitation Card

A Home Assistant dashboard card that shows today's rain as a glass drop. The drop fills as the rain total rises, and its scale follows the forecast. Beside the drop are the current rate, the peak rate, a grid of extra figures and a 12-hour history strip. The drop-fill idea comes from [t1gr0u/rain-gauge-card](https://github.com/t1gr0u/rain-gauge-card).

- **Dynamic scale:** full scale = forecast (or today's total, if higher) × `headroom`, rounded up to 1, 2, 2.5 or 5 × 10ⁿ. The scale never goes below `min_scale`. When the forecast changes, the ruler relabels and the fill animates to its new level.
- **Dynamic size:** the card reflows to its own width. Wide is three columns, medium is two, and narrow is stacked. In a sections view the height is set to fit the content.
- **Toggles:** every Additional Info tile, and every section of the card, can be switched on or off in the visual editor.

![Precipitation Card, dark theme](https://raw.githubusercontent.com/BigByte76/precipitation-card/main/images/screenshot-dark.png)

![Precipitation Card, light theme](https://raw.githubusercontent.com/BigByte76/precipitation-card/main/images/screenshot-light.png)

<!-- ha-marketplace:exclude-start -->
## Install

[![Open your Home Assistant instance and open a repository in the Marketplace.](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=BigByte76&repository=precipitation-card&category=plugin)

In Home Assistant 2026.11 or later, use the button above. You can also go to **Settings → Marketplace**, add `https://github.com/BigByte76/precipitation-card` as a custom repository of type **Dashboard**, and install it. On older versions, install it through HACS the same way. The dashboard resource is added for you. Reload the browser afterwards.

### Manual install

1. Download `precipitation-card.js` from the [latest release](https://github.com/BigByte76/precipitation-card/releases/latest) to `/config/www/precipitation-card.js`.
2. Go to **Settings → Dashboards → ⋮ → Resources → Add resource**, enter URL `/local/precipitation-card.js?v=1.0.0` and choose type **JavaScript module**.
3. Hard-refresh the browser.

When you update the file manually, change `?v=` so browsers fetch the new copy.
<!-- ha-marketplace:exclude-end -->

## Usage

Add **Precipitation Card** from the card picker. The editor looks for rain sensors and fills them in, or you can write the YAML yourself.

## Example

```yaml
type: custom:precipitation-card
entity: sensor.gw3000c_daily_rain_piezo
rate_entity: sensor.gw3000c_rain_rate_piezo
forecast_entity: sensor.hillside_rain_amount_max_0
forecast_min_entity: sensor.hillside_rain_amount_min_0
probability_entity: sensor.hillside_rain_chance_0
week_entity: sensor.gw3000c_weekly_rain_piezo
month_entity: sensor.gw3000c_monthly_rain_piezo
year_entity: sensor.gw3000c_yearly_rain_piezo
show_year: false
```

## Options

| Option | Default | Description |
|---|---|---|
| `entity` | **required** | Today's rain total. Use a sensor with `state_class: total_increasing` so the Yesterday, 12h history and Last Rain values work. |
| `rate_entity` | – | Rain rate (mm/h or in/h). Drives Current Rate, the Dry/Light/Moderate/Heavy label, Peak and the wave animation. |
| `forecast_entity` | – | Forecast rain for today. Sets the drop scale and the "Expected" line. |
| `forecast_min_entity` | – | Lower end of the forecast. When set, "Expected" shows a range. |
| `probability_entity` | – | Chance of rain in %. |
| `week_entity`, `month_entity`, `year_entity` | – | Period totals for the info tiles. |
| `yesterday_entity` | – | Leave empty to work yesterday's total out from recorder statistics. |
| `last_rain_entity` | – | A timestamp sensor. Leave empty to work it out from statistics (last 7 days). |
| `title` | `Precipitation` | Header title. |
| `layout` | `auto` | `compact` fits a 12-column × 3-row cell (the space of six half-width tiles). `auto` switches to compact whenever the card is given a fixed height under 260 px, e.g. `grid_options: {rows: 3}`. `full` always uses the full layout. |
| `min_scale` | `5` | The smallest full-scale value the drop uses. |
| `headroom` | `1.25` | Multiplier applied above the forecast or total. |
| `max_scale` | – | A fixed full scale. Setting it turns the dynamic scale off. |
| `decimals` | `1` | Decimal places shown. |
| `accent_color` | `#4fc3f7` | Liquid, bar and icon colour. |
| `tap_action` | more-info | Action for the title, drop and total. Each tile opens its own entity. |
| `show_yesterday`, `show_week`, `show_month`, `show_year`, `show_last_rain`, `show_probability` | `true` | Additional Info tiles. |
| `show_header`, `show_expected`, `show_rate`, `show_peak`, `show_history`, `show_footer` | `true` | Card sections. |

The card follows your theme: it uses `--primary-text-color`, `--secondary-text-color`, `--divider-color` and the card background. The intensity bands are Light < 2.5, Moderate < 10, Heavy < 50 and Violent ≥ 50 mm/h.

## Development

Run `python3 -m http.server` in this folder and open `http://localhost:8000/dev/preview.html`. It uses a mock `hass` object, with sliders for the total, forecast and rate, and shows the card at three widths. Query options are `?total=14&forecast=18&rate=12&light=1&widths=1000,600,360`.

## Support

Report bugs and ideas at https://github.com/BigByte76/precipitation-card/issues.

This is a community project. It is not supported by the Home Assistant project.

## License

MIT. See [LICENSE](LICENSE).
