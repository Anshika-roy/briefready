"""Create tables, roles, permissions, and seed initial admin/demo users: python -m app.setup_db"""
import sys
from .seed import init_db

if __name__ == "__main__":
    seed_demo = "--no-demo" not in sys.argv
    init_db(seed_demo=seed_demo)
    print("Database ready" + (" (with demo accounts & sample projects)" if seed_demo else ""))
