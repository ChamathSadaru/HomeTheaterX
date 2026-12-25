import os
import socket
import threading
import time

# Lightweight connectivity probe targets (host, port)
_PROBE_TARGETS = (
    ("1.1.1.1", 53),
    ("8.8.8.8", 53),
    ("9.9.9.9", 53),
    ("www.google.com", 443),
)


def has_internet_connection(timeout=1.5):
    """Return True if at least one external TCP endpoint is reachable."""
    for host, port in _PROBE_TARGETS:
        sock = None
        try:
            sock = socket.create_connection((host, port), timeout=timeout)
            return True
        except OSError:
            continue
        finally:
            if sock is not None:
                try:
                    sock.close()
                except OSError:
                    pass
    return False


def wait_for_internet_or_exit(base_dir=None, retry_interval=3.0):
    """
    Checks internet connectivity at startup.
    - Returns True immediately when online.
    - When offline, shows a dark HomeTheaterX error dialog, keeps retrying in
      the background, and returns True automatically as soon as internet returns.
    - Returns False if the user chooses Exit (caller should exit cleanly with code 0).
    """
    if has_internet_connection():
        return True

    print("[Network] No internet connection detected. Waiting before opening HomeTheaterX...")

    try:
        import tkinter as tk
    except Exception:
        # Headless fallback without tkinter
        while not has_internet_connection():
            time.sleep(retry_interval)
        return True

    result = {"connected": False, "cancelled": False}
    stop_event = threading.Event()
    retry_now_event = threading.Event()

    root = tk.Tk()
    root.title("HomeTheaterX — No Internet Connection")
    root.configure(bg="#07070a")
    root.resizable(False, False)
    root.attributes("-topmost", True)

    width, height = 430, 232
    screen_w = root.winfo_screenwidth()
    screen_h = root.winfo_screenheight()
    pos_x = max(0, (screen_w - width) // 2)
    pos_y = max(0, (screen_h - height) // 2)
    root.geometry(f"{width}x{height}+{pos_x}+{pos_y}")

    # Load app icon if present
    if base_dir:
        icon_path = os.path.join(base_dir, "Icon.ico")
        if os.path.exists(icon_path):
            try:
                root.iconbitmap(icon_path)
            except Exception:
                pass

    # Outer accent border frame
    card = tk.Frame(root, bg="#0d0d12", highlightbackground="#27272a", highlightthickness=1)
    card.pack(fill="both", expand=True, padx=10, pady=10)

    accent_bar = tk.Frame(card, bg="#f59e0b", height=3)
    accent_bar.pack(fill="x", side="top")

    body = tk.Frame(card, bg="#0d0d12", padx=22, pady=18)
    body.pack(fill="both", expand=True)

    title_lbl = tk.Label(
        body,
        text="No Internet Connection",
        font=("Segoe UI", 14, "bold"),
        fg="#f4f4f5",
        bg="#0d0d12",
        anchor="w",
    )
    title_lbl.pack(fill="x")

    msg_lbl = tk.Label(
        body,
        text=(
            "An active internet connection is required to launch HomeTheaterX.\n"
            "The app will open automatically as soon as you're back online."
        ),
        font=("Segoe UI", 9),
        fg="#a1a1aa",
        bg="#0d0d12",
        justify="left",
        anchor="w",
    )
    msg_lbl.pack(fill="x", pady=(8, 12))

    status_var = tk.StringVar(value=f"Offline — retrying every {int(retry_interval)} seconds...")
    status_lbl = tk.Label(
        body,
        textvariable=status_var,
        font=("Consolas", 9),
        fg="#f59e0b",
        bg="#14141b",
        padx=10,
        pady=6,
        anchor="w",
        highlightbackground="#27272a",
        highlightthickness=1,
    )
    status_lbl.pack(fill="x", pady=(0, 14))

    btn_row = tk.Frame(body, bg="#0d0d12")
    btn_row.pack(fill="x", side="bottom")

    def on_exit():
        result["cancelled"] = True
        stop_event.set()
        retry_now_event.set()
        try:
            root.quit()
        except Exception:
            pass

    def on_retry():
        if not result["connected"] and not stop_event.is_set():
            status_var.set("Checking internet connection...")
            status_lbl.configure(fg="#fbbf24")
            retry_now_event.set()

    exit_btn = tk.Button(
        btn_row,
        text="Exit",
        command=on_exit,
        font=("Segoe UI", 9, "bold"),
        fg="#d4d4d8",
        bg="#18181b",
        activebackground="#27272a",
        activeforeground="#ffffff",
        relief="flat",
        bd=0,
        padx=16,
        pady=6,
        cursor="hand2",
        highlightbackground="#27272a",
        highlightthickness=1,
    )
    exit_btn.pack(side="right")

    retry_btn = tk.Button(
        btn_row,
        text="Retry Now",
        command=on_retry,
        font=("Segoe UI", 9, "bold"),
        fg="#09090b",
        bg="#f59e0b",
        activebackground="#fbbf24",
        activeforeground="#09090b",
        relief="flat",
        bd=0,
        padx=16,
        pady=6,
        cursor="hand2",
    )
    retry_btn.pack(side="right", padx=(0, 8))

    root.protocol("WM_DELETE_WINDOW", on_exit)
    root.bind("<Escape>", lambda _e: on_exit())

    # Force dialog above whatever screen/window is currently active
    def force_on_top():
        try:
            root.deiconify()
            root.lift()
            root.attributes("-topmost", True)
            root.focus_force()
            if os.name == "nt":
                import ctypes
                hwnd = ctypes.windll.user32.GetParent(root.winfo_id()) or root.winfo_id()
                HWND_TOPMOST = -1
                SWP_NOMOVE = 0x0002
                SWP_NOSIZE = 0x0001
                SWP_SHOWWINDOW = 0x0040
                ctypes.windll.user32.SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW)
                ctypes.windll.user32.SetForegroundWindow(hwnd)
        except Exception:
            pass

    root.after(10, force_on_top)
    root.after(250, force_on_top)

    def mark_connected():
        if result["cancelled"]:
            return
        accent_bar.configure(bg="#10b981")
        status_var.set("Internet connected! Opening HomeTheaterX...")
        status_lbl.configure(fg="#34d399")
        retry_btn.configure(state="disabled")
        root.after(450, lambda: root.quit())

    def monitor_loop():
        attempt = 0
        while not stop_event.is_set():
            attempt += 1
            if attempt > 1:
                try:
                    root.after(0, lambda: status_var.set("Checking internet connection..."))
                except Exception:
                    return

            if has_internet_connection():
                result["connected"] = True
                stop_event.set()
                try:
                    root.after(0, mark_connected)
                except Exception:
                    pass
                return

            try:
                root.after(
                    0,
                    lambda n=attempt: status_var.set(
                        f"Offline (attempt {n}) — retrying every {int(retry_interval)}s..."
                    ),
                )
            except Exception:
                return

            retry_now_event.wait(timeout=retry_interval)
            retry_now_event.clear()

    threading.Thread(target=monitor_loop, daemon=True).start()

    try:
        root.mainloop()
    finally:
        stop_event.set()
        retry_now_event.set()
        try:
            root.destroy()
        except Exception:
            pass

    return result["connected"] and not result["cancelled"]
