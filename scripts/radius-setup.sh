#!/bin/bash
# ==============================================================================
# Light.Bill FreeRADIUS Auto-Setup Script for Ubuntu/Debian
# ==============================================================================

# Ensure script is run as root
if [ "$EUID" -ne 0 ]; then
  echo "Please run as root (use sudo)"
  exit
fi

echo "============================================================"
echo " Light.Bill FreeRADIUS + rlm_rest Installation"
echo "============================================================"

# 1. Ask for API Endpoint
read -p "Enter Light.Bill API Base URL (e.g., https://billing.yourdomain.com/api/radius): " API_URL

if [ -z "$API_URL" ]; then
    echo "API URL cannot be empty. Exiting."
    exit 1
fi

# 2. Update and Install FreeRADIUS and utils
echo "-> Updating package lists..."
apt-get update -y

echo "-> Installing FreeRADIUS and REST module..."
apt-get install -y freeradius freeradius-utils freeradius-rest

# 3. Enable rlm_rest module
echo "-> Configuring rlm_rest..."
cd /etc/freeradius/3.0/mods-available

# Backup original rest file
if [ ! -f rest.orig ]; then
    cp rest rest.orig
fi

# Create new rest config
cat > rest <<EOF
rest {
    connect_uri = "${API_URL}"

    # Use JSON for encoding attributes
    body = 'json'

    # Authentication request
    authenticate {
        uri = "\${..connect_uri}/auth"
        method = 'post'
        body = 'json'
    }

    # Accounting request
    accounting {
        uri = "\${..connect_uri}/acct"
        method = 'post'
        body = 'json'
    }
}
EOF

# Link to mods-enabled
ln -sf /etc/freeradius/3.0/mods-available/rest /etc/freeradius/3.0/mods-enabled/rest

# 4. Configure Virtual Server (default)
echo "-> Updating default virtual server to use REST..."
cd /etc/freeradius/3.0/sites-available

if [ ! -f default.orig ]; then
    cp default default.orig
fi

# We will inject 'rest' into authorize, authenticate, and accounting sections
# A simple sed script or rewriting might be too complex for a generalized script,
# so we will use a streamlined default config or instruct the user.
# For simplicity, we create a lightbill-rest site

cat > lightbill-rest <<EOF
server default {
    listen {
        type = auth
        ipaddr = *
        port = 0
        limit {
            max_connections = 16
            lifetime = 0
            idle_timeout = 30
        }
    }

    listen {
        type = acct
        ipaddr = *
        port = 0
        limit {
            max_pps = 0
        }
    }

    authorize {
        # Process requests through REST module
        rest
        if (ok) {
            update control {
                Auth-Type := rest
            }
        }
    }

    authenticate {
        Auth-Type rest {
            rest
        }
    }

    accounting {
        rest
    }
}
EOF

# Disable default and inner-tunnel, enable lightbill-rest
rm -f /etc/freeradius/3.0/sites-enabled/default
rm -f /etc/freeradius/3.0/sites-enabled/inner-tunnel
ln -sf /etc/freeradius/3.0/sites-available/lightbill-rest /etc/freeradius/3.0/sites-enabled/lightbill-rest

# 5. Setup Clients (MikroTik routers)
echo "-> Configuring clients.conf..."
cd /etc/freeradius/3.0

if [ ! -f clients.conf.orig ]; then
    cp clients.conf clients.conf.orig
fi

# Accept from any IP (or you can restrict to specific subnet)
# MikroTik should send NAS-IP-Address which Light.Bill validates anyway
cat > clients.conf <<EOF
client all_routers {
    ipaddr = 0.0.0.0/0
    secret = testing123  # You should change this to a secure, global secret or manage it per-client
    require_message_authenticator = no
}
EOF

# 6. Restart Service
echo "-> Restarting FreeRADIUS service..."
systemctl restart freeradius
systemctl enable freeradius

echo "============================================================"
echo " Installation Complete!"
echo " FreeRADIUS is now listening on UDP 1812 and 1813."
echo " Incoming requests will be forwarded to: ${API_URL}"
echo " Make sure your MikroTik RADIUS secret is set to 'testing123'."
echo "============================================================"
