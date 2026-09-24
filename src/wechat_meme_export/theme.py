"""Shared Miku palette and ttk styling for all application windows."""

from dataclasses import dataclass
from tkinter import ttk


@dataclass(frozen=True)
class Theme:
    name: str
    background: str
    surface: str
    foreground: str
    muted: str
    accent: str
    accent_alt: str
    select_bg: str
    select_fg: str
    font: tuple = ("Microsoft YaHei UI", 10)
    small_font: tuple = ("Microsoft YaHei UI", 8)
    title_font: tuple = ("Microsoft YaHei UI", 16, "bold")
    success_font: tuple = ("Microsoft YaHei UI", 12, "bold")
    button_padding: tuple = (10, 7)
    border_width: int = 1


THEMES = {
    "miku_live": Theme(
        "MIKU LIVE", "#17213B", "#17213B", "#F2FAFA", "#39C5BB",
        "#39C5BB", "#F28CA8", "#39C5BB", "#17213B",
    ),
    "miku_mist": Theme(
        "MIKU MIST", "#F2FAFA", "#F2FAFA", "#17213B", "#39C5BB",
        "#39C5BB", "#F28CA8", "#39C5BB", "#17213B",
    ),
}


def configure_ttk(style: ttk.Style, theme: Theme) -> None:
    """Apply the shared palette to ttk controls using Tk's clam renderer."""
    style.theme_use("clam")
    style.configure(".", background=theme.background, foreground=theme.foreground,
                    font=theme.font, bordercolor=theme.accent)
    style.configure("TFrame", background=theme.background)
    style.configure("Surface.TFrame", background=theme.surface)
    style.configure("TLabel", background=theme.background, foreground=theme.foreground)
    style.configure("Muted.TLabel", background=theme.background, foreground=theme.muted)
    style.configure("Warning.TLabel", background=theme.background, foreground=theme.accent_alt)
    style.configure("Title.TLabel", background=theme.background, foreground=theme.accent,
                    font=theme.title_font)
    style.configure("Small.TLabel", background=theme.background, foreground=theme.muted,
                    font=theme.small_font)
    style.configure("Success.TLabel", background=theme.background, foreground=theme.accent,
                    font=theme.success_font)
    style.configure("Stage.TLabel", background=theme.surface, foreground=theme.foreground)
    style.configure("TLabelframe", background=theme.background, foreground=theme.accent,
                    bordercolor=theme.accent, borderwidth=theme.border_width)
    style.configure("TLabelframe.Label", background=theme.background, foreground=theme.accent,
                    font=theme.font + ("bold",))
    style.configure("TButton", background=theme.surface, foreground=theme.foreground,
                    bordercolor=theme.accent, padding=theme.button_padding, focusthickness=1)
    style.map("TButton", background=[("active", theme.accent), ("pressed", theme.accent_alt),
                                     ("disabled", theme.surface)],
              foreground=[("active", theme.select_fg), ("pressed", theme.foreground),
                          ("disabled", theme.muted)])
    style.configure("Accent.TButton", background=theme.accent, foreground=theme.select_fg,
                    font=theme.font + ("bold",))
    style.map("Accent.TButton", background=[("active", theme.accent_alt), ("pressed", theme.accent)])
    style.configure("TEntry", fieldbackground=theme.surface, foreground=theme.foreground,
                    insertcolor=theme.foreground)
    style.configure("TCombobox", fieldbackground=theme.surface, foreground=theme.foreground,
                    arrowcolor=theme.accent)
    style.map("TCombobox", fieldbackground=[("readonly", theme.surface)],
              foreground=[("readonly", theme.foreground)])
    style.configure("TCheckbutton", background=theme.background, foreground=theme.foreground)
    style.map("TCheckbutton", background=[("active", theme.background)])
    style.configure("TRadiobutton", background=theme.background, foreground=theme.foreground)
    style.configure("TProgressbar", background=theme.accent, troughcolor=theme.surface,
                    bordercolor=theme.surface, lightcolor=theme.accent, darkcolor=theme.accent)
    style.configure("Treeview", background=theme.surface, fieldbackground=theme.surface,
                    foreground=theme.foreground, rowheight=28)
    style.map("Treeview", background=[("selected", theme.accent)],
              foreground=[("selected", theme.select_fg)])
    style.configure("Vertical.TScrollbar", background=theme.surface, troughcolor=theme.background,
                    arrowcolor=theme.accent)
