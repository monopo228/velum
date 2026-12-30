# Test helper: reads open menus. A line with handles of windows (see ui.py) gives a line of
# JSON: [name, enabled, x, y, width, height, handle] for every item.
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [Windows.Automation.AutomationElement]
$items = New-Object Windows.Automation.PropertyCondition($A::ControlTypeProperty, [Windows.Automation.ControlType]::MenuItem)
[Console]::Out.WriteLine('ready')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $found = @()
  foreach ($handle in $line.Split(' ', [StringSplitOptions]::RemoveEmptyEntries)) {
    try {
      foreach ($each in $A::FromHandle([IntPtr][long]$handle).FindAll('Descendants', $items)) {
        $r = $each.Current.BoundingRectangle
        $found += , @($each.Current.Name, $each.Current.IsEnabled, [int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height, [long]$handle)
      }
    } catch {}  # The menu has closed.
  }
  [Console]::Out.WriteLine((ConvertTo-Json -Compress -InputObject @($found)))
}
